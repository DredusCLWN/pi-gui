import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ExtensionFactory, ToolDefinition } from "@earendil-works/pi-coding-agent";

/**
 * Read-only recall over pi's own session files. The JSONL transcripts stay the source of
 * truth; this index is a disposable projection that can be deleted and rebuilt at any time.
 * No model calls: a query returns stored messages, the same way the transcript shows them.
 */
const MAX_TEXT_CHARS = 2_000;
const MAX_RESULTS = 5;
const WINDOW_RADIUS = 3;
const SYNC_THROTTLE_MS = 60_000;
const SNIPPET_CHARS = 280;

export interface SessionSearchHit {
  readonly sessionId: string;
  readonly messageIndex: number;
  readonly role: string;
  readonly timestamp: string;
  readonly snippet: string;
}

export interface SessionSearchWindowEntry {
  readonly messageIndex: number;
  readonly role: string;
  readonly timestamp: string;
  readonly text: string;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (part && typeof part === "object" && (part as { type?: string }).type === "text") {
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string") parts.push(text);
    }
  }
  return parts.join("\n");
}

function sanitizeQuery(query: string): string {
  const tokens = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}_-]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 1);
  return [...new Set(tokens)].map((token) => `"${token.replaceAll('"', "")}"`).join(" OR ");
}

export class SessionSearchIndex {
  private readonly databasePath: string;
  private readonly sessionsRoot: string;
  private database: DatabaseSync | undefined;
  private lastSyncMs = 0;

  constructor(private readonly agentDir: string) {
    this.databasePath = join(agentDir, "index", "sessions.sqlite");
    this.sessionsRoot = join(agentDir, "sessions");
  }

  private db(): DatabaseSync {
    if (this.database) return this.database;
    mkdirSync(dirname(this.databasePath), { recursive: true });
    const database = new DatabaseSync(this.databasePath);
    database.exec(`
      CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, session_id TEXT NOT NULL, mtime_ms INTEGER NOT NULL, size INTEGER NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS messages USING fts5(
        session_id UNINDEXED,
        msg_index UNINDEXED,
        role UNINDEXED,
        ts UNINDEXED,
        text
      );
    `);
    this.database = database;
    return database;
  }

  private sessionFiles(): string[] {
    if (!existsSync(this.sessionsRoot)) return [];
    const files: string[] = [];
    const walk = (directory: string) => {
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".jsonl")) files.push(path);
      }
    };
    walk(this.sessionsRoot);
    return files.sort();
  }

  private parseSession(path: string): {
    sessionId: string;
    entries: Array<[number, string, string, string]>;
  } {
    const entries: Array<[number, string, string, string]> = [];
    let sessionId = path.replace(/^.*[\\/]/, "").replace(/\.jsonl$/, "");
    let messageIndex = 0;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (entry.type === "session" && typeof entry.id === "string") {
        sessionId = entry.id;
        continue;
      }
      if (entry.type !== "message") continue;
      const message = entry.message as { role?: string; content?: unknown } | undefined;
      const role = message?.role;
      if (role !== "user" && role !== "assistant") continue;
      const text = messageText(message?.content).slice(0, MAX_TEXT_CHARS);
      if (!text.trim()) continue;
      const timestamp = typeof entry.timestamp === "string" ? entry.timestamp : "";
      entries.push([messageIndex, role, timestamp, text]);
      messageIndex += 1;
    }
    return { sessionId, entries };
  }

  /** Reindexes changed files only; a missing index is rebuilt from scratch on first use. */
  sync(force = false): void {
    if (!force && Date.now() - this.lastSyncMs < SYNC_THROTTLE_MS) return;
    const database = this.db();
    const files = this.sessionFiles();
    const known = new Map(
      database
        .prepare("SELECT path, mtime_ms, size FROM files")
        .all()
        .map((row) => [String(row.path), row] as const),
    );

    for (const path of files) {
      const stat = statSync(path);
      const previous = known.get(path);
      if (
        previous &&
        Number(previous.mtime_ms) === stat.mtimeMs &&
        Number(previous.size) === stat.size
      ) {
        known.delete(path);
        continue;
      }
      const { sessionId, entries } = this.parseSession(path);
      const rowids = database
        .prepare("SELECT rowid FROM messages WHERE session_id = ?")
        .all(sessionId);
      const remove = database.prepare("DELETE FROM messages WHERE rowid = ?");
      database.exec("BEGIN");
      try {
        for (const row of rowids) remove.run(Number(row.rowid));
        const insert = database.prepare(
          "INSERT INTO messages (session_id, msg_index, role, ts, text) VALUES (?, ?, ?, ?, ?)",
        );
        for (const [messageIndex, role, timestamp, text] of entries) {
          insert.run(sessionId, messageIndex, role, timestamp, text);
        }
        database
          .prepare(
            "INSERT INTO files (path, session_id, mtime_ms, size) VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET session_id = excluded.session_id, mtime_ms = excluded.mtime_ms, size = excluded.size",
          )
          .run(path, sessionId, stat.mtimeMs, stat.size);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
      known.delete(path);
    }

    // Files that disappeared must not answer queries from a stale index.
    for (const path of known.keys()) {
      const rows = database.prepare("SELECT session_id FROM files WHERE path = ?").get(path);
      if (rows?.session_id) {
        const cleanup = database.prepare("DELETE FROM messages WHERE session_id = ?");
        cleanup.run(String(rows.session_id));
      }
      database.prepare("DELETE FROM files WHERE path = ?").run(path);
    }
    this.lastSyncMs = Date.now();
  }

  search(query: string, sessionId?: string, limit = MAX_RESULTS): SessionSearchHit[] {
    this.sync();
    const match = sanitizeQuery(query);
    if (!match) return [];
    const bounded = Math.max(1, Math.min(limit, MAX_RESULTS));
    const statement = this.db().prepare(`
      SELECT session_id, msg_index, role, ts, snippet(messages, 4, '[', ']', '...', 14) AS snippet
      FROM messages
      WHERE messages MATCH ? ${sessionId ? "AND session_id = ?" : ""}
      ORDER BY rank
      LIMIT ?
    `);
    const rows = sessionId
      ? statement.all(match, sessionId, bounded)
      : statement.all(match, bounded);
    return rows.map((row) => ({
      sessionId: String(row.session_id),
      messageIndex: Number(row.msg_index),
      role: String(row.role),
      timestamp: String(row.ts),
      snippet: String(row.snippet).slice(0, SNIPPET_CHARS),
    }));
  }

  window(
    sessionId: string,
    messageIndex: number,
    radius = WINDOW_RADIUS,
  ): SessionSearchWindowEntry[] {
    this.sync();
    const rows = this.db()
      .prepare(
        "SELECT msg_index, role, ts, text FROM messages WHERE session_id = ? AND msg_index BETWEEN ? AND ? ORDER BY msg_index",
      )
      .all(sessionId, Math.max(0, messageIndex - radius), messageIndex + radius);
    return rows.map((row) => ({
      messageIndex: Number(row.msg_index),
      role: String(row.role),
      timestamp: String(row.ts),
      text: String(row.text).slice(0, SNIPPET_CHARS),
    }));
  }

  close(): void {
    this.database?.close();
    this.database = undefined;
    this.lastSyncMs = 0;
  }

  recent(sessionId: string, limit = 8): SessionSearchWindowEntry[] {
    this.sync();
    const rows = this.db()
      .prepare(
        "SELECT msg_index, role, ts, text FROM messages WHERE session_id = ? ORDER BY msg_index DESC LIMIT ?",
      )
      .all(sessionId, Math.max(1, Math.min(limit, 12)));
    return rows
      .map((row) => ({
        messageIndex: Number(row.msg_index),
        role: String(row.role),
        timestamp: String(row.ts),
        text: String(row.text).slice(0, SNIPPET_CHARS),
      }))
      .reverse();
  }
}

function renderHit(hit: SessionSearchHit): string {
  const when = hit.timestamp ? ` ${hit.timestamp}` : "";
  return `[${hit.sessionId}#${hit.messageIndex}] ${hit.role}${when}: ${hit.snippet}`;
}

function renderWindowEntry(entry: SessionSearchWindowEntry): string {
  return `[${entry.messageIndex}] ${entry.role}: ${entry.text}`;
}

export function sessionSearchTool(
  agentDir: string,
  sharedIndex?: SessionSearchIndex,
): ToolDefinition {
  const index = sharedIndex ?? new SessionSearchIndex(agentDir);
  return {
    name: "session_search",
    label: "Session search",
    exposure: "deferred",
    defaultActive: false,
    description:
      "Search the user's own past conversations by keyword and return the stored messages, not a summary. No model calls: results are real transcript text. Shapes: {query} finds sessions; {query, session_id} searches inside one; {session_id, around_message_id} reads around a hit; {session_id} reads the end of that session. Use it when the user refers to an earlier discussion, decision or command and the current transcript does not contain it. Cite the returned session id and message index; never invent history.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Keywords to find in past user and assistant messages",
        },
        session_id: {
          type: "string",
          description: "Limit the search to one session, or read that session",
        },
        around_message_id: {
          type: "integer",
          minimum: 0,
          description: "Message index to read around; needs session_id",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_RESULTS,
          description: `Maximum hits, default ${MAX_RESULTS}`,
        },
      },
    },
    async execute(_callId, input) {
      const params = input as {
        query?: unknown;
        session_id?: unknown;
        around_message_id?: unknown;
        limit?: unknown;
      };
      const query = typeof params.query === "string" ? params.query.trim() : "";
      const sessionId = typeof params.session_id === "string" ? params.session_id.trim() : "";
      const around = Number.isInteger(params.around_message_id)
        ? Number(params.around_message_id)
        : undefined;
      const limit = Number.isInteger(params.limit) ? Number(params.limit) : MAX_RESULTS;

      if (!query && !sessionId) {
        return {
          content: [{ type: "text", text: "Give a query, a session_id, or both." }],
          details: { error: "missing input" },
          isError: true,
        };
      }
      if (!query && sessionId) {
        const entries =
          around !== undefined ? index.window(sessionId, around) : index.recent(sessionId);
        if (entries.length === 0) {
          return {
            content: [{ type: "text", text: `No stored messages for session ${sessionId}.` }],
            details: { entries: 0 },
          };
        }
        return {
          content: [{ type: "text", text: entries.map(renderWindowEntry).join("\n") }],
          details: { entries: entries.length },
        };
      }
      const hits = index.search(query, sessionId || undefined, limit);
      if (hits.length === 0) {
        return {
          content: [{ type: "text", text: `No past messages match ${JSON.stringify(query)}.` }],
          details: { hits: 0 },
        };
      }
      return {
        content: [{ type: "text", text: hits.map(renderHit).join("\n") }],
        details: { hits: hits.length },
      };
    },
  } as ToolDefinition;
}

export function sessionSearchExtension(agentDir: string): ExtensionFactory {
  return (pi) => {
    pi.registerTool(sessionSearchTool(agentDir));
  };
}
