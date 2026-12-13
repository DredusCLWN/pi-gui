import { randomUUID } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { workspaceSourceFingerprint } from "./workspace-source-fingerprint.js";
import { assertWorkspacePath } from "./local-operation-safety.js";
import { writeJsonFileAtomic } from "@pi-gui/catalogs/node/atomic-write";
import {
  acquireLeaseFile,
  currentLeaseIdentity,
  defaultIsPidAlive,
  releaseLeaseFile,
} from "./session-lease.js";

export interface ProjectNote {
  readonly id: string;
  readonly text: string;
  readonly tags: readonly string[];
  readonly checkedAt: string;
  readonly source: {
    readonly kind: "user" | "tool";
    readonly id: string;
    readonly toolName?: string;
    readonly excerpt: string;
    readonly workspaceFingerprint?: string;
  };
}

function validateNote(value: unknown): ProjectNote {
  if (!value || typeof value !== "object") throw new Error("Invalid project notes record.");
  const note = value as Partial<ProjectNote>;
  if (
    typeof note.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,40}$/.test(note.id) ||
    typeof note.text !== "string" ||
    !note.text.trim() ||
    note.text.length > 600 ||
    !Array.isArray(note.tags) ||
    note.tags.length > 6 ||
    !note.tags.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 40) ||
    typeof note.checkedAt !== "string" ||
    !Number.isFinite(Date.parse(note.checkedAt)) ||
    !note.source ||
    !["user", "tool"].includes(note.source.kind) ||
    typeof note.source.id !== "string" ||
    typeof note.source.excerpt !== "string" ||
    note.source.excerpt.length > 300 ||
    (note.source.workspaceFingerprint !== undefined &&
      !/^[a-f0-9]{64}$/.test(note.source.workspaceFingerprint)) ||
    (note.source.toolName !== undefined && typeof note.source.toolName !== "string")
  )
    throw new Error("Invalid project notes record.");
  return note as ProjectNote;
}

/** Atomic writes plus the existing cross-process lease prevent lost concurrent updates. */
export class ProjectNoteStore {
  private readonly directory: string;
  private readonly path: string;
  constructor(private readonly root: string) {
    this.directory = join(root, ".pi");
    this.path = join(this.directory, "project-notes.json");
  }
  async fingerprint(): Promise<string | undefined> {
    return workspaceSourceFingerprint(this.root);
  }
  async readCurrent(): Promise<ProjectNote[]> {
    const notes = await this.read();
    if (!notes.some((note) => note.source.kind === "tool")) return notes;
    const fingerprint = await this.fingerprint();
    return notes.filter(
      (note) =>
        note.source.kind === "user" ||
        (fingerprint !== undefined && note.source.workspaceFingerprint === fingerprint),
    );
  }
  async read(): Promise<ProjectNote[]> {
    await assertWorkspacePath(this.root, this.path);
    let text: string;
    try {
      if ((await stat(this.path)).size > 512 * 1024)
        throw new Error("Invalid project notes: file exceeds 512 KiB.");
      text = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("Invalid project notes JSON; repair the file before saving notes.");
    }
    const record = parsed as { version?: unknown; notes?: unknown } | null;
    if (
      !record ||
      record.version !== 1 ||
      !Array.isArray(record.notes) ||
      record.notes.length > 64 ||
      Object.keys(record).some((key) => !["version", "notes"].includes(key))
    )
      throw new Error("Invalid project notes schema; the file was left intact.");
    const notes = record.notes.map(validateNote);
    if (new Set(notes.map((note) => note.id)).size !== notes.length)
      throw new Error("Invalid project notes: duplicate IDs.");
    return notes;
  }
  async put(value: ProjectNote, signal?: AbortSignal): Promise<void> {
    await assertWorkspacePath(this.root, this.path);
    let note = validateNote(value);
    if (note.source.kind === "tool") {
      const workspaceFingerprint = await this.fingerprint();
      note = {
        ...note,
        source: { ...note.source, ...(workspaceFingerprint ? { workspaceFingerprint } : {}) },
      };
    }
    await this.mutate(signal, (notes) => {
      const index = notes.findIndex((item) => item.id === note.id);
      if (index >= 0) notes[index] = note;
      else {
        if (notes.length >= 64)
          throw new Error("Project notes limit is 64. Update an existing note by ID.");
        notes.push(note);
      }
    });
  }

  /** Removes one note. An unknown id is a no-op so a repeated click stays harmless. */
  async remove(id: string, signal?: AbortSignal): Promise<void> {
    await this.mutate(signal, (notes) => {
      const index = notes.findIndex((item) => item.id === id);
      if (index >= 0) notes.splice(index, 1);
    });
  }

  /** Read-modify-write under the cross-process lease shared with concurrent sessions. */
  private async mutate(
    signal: AbortSignal | undefined,
    change: (notes: ProjectNote[]) => void,
  ): Promise<void> {
    await assertWorkspacePath(this.root, this.path);
    await mkdir(this.directory, { recursive: true });
    const lease = `${this.path}.lock`;
    await assertWorkspacePath(this.root, lease);
    const self = { ...currentLeaseIdentity(), token: randomUUID() };
    const deadline = Date.now() + 5000;
    for (;;) {
      signal?.throwIfAborted();
      const result = await acquireLeaseFile(lease, {
        self,
        now: Date.now(),
        ttlMs: 30_000,
        isPidAlive: defaultIsPidAlive,
      });
      if (result.status === "acquired") break;
      if (Date.now() >= deadline)
        throw new Error("Project notes are busy in another session. Retry the save shortly.");
      await pause(25, undefined, { signal });
    }
    try {
      const notes = await this.read();
      change(notes);
      signal?.throwIfAborted();
      if (Buffer.byteLength(JSON.stringify({ version: 1, notes }, null, 2), "utf8") > 512 * 1024)
        throw new Error("Project notes exceed 512 KiB; update a shorter existing note.");
      await writeJsonFileAtomic(this.path, { version: 1, notes });
    } finally {
      await releaseLeaseFile(lease, self);
    }
  }
}

export function renderProjectNote(note: ProjectNote): string {
  return `${note.id} [recorded ${note.checkedAt.slice(0, 10)}, ${note.source.toolName ?? "user decision"}; reference, recheck before use]: ${note.text}`;
}

/** The budget uses UTF-8 / 3 as an estimate; actual tokenization depends on the model. */
export function selectProjectNotes(
  notes: readonly ProjectNote[],
  query: string,
  budgetTokens = 512,
  detailed = false,
): ProjectNote[] {
  if (!Number.isSafeInteger(budgetTokens) || budgetTokens < 64 || budgetTokens > 2048)
    throw new Error("budget_tokens must be an integer from 64 to 2048.");
  const ignored = new Set([
    "the",
    "and",
    "for",
    "this",
    "with",
    "please",
    "это",
    "для",
    "как",
    "нужно",
  ]);
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_-]{2,}/gu) ?? [])].filter(
    (term) => !ignored.has(term),
  );
  const ranked = notes
    .map((note) => {
      const haystack = `${note.id} ${note.tags.join(" ")} ${note.text}`.toLowerCase();
      // Russian inflections change the ending ("сайдбар" vs "сайдбаре"): a shared five-character
      // stem keeps the query useful without matching unrelated notes.
      const matches = (term: string) =>
        haystack.includes(term) || (term.length >= 6 && haystack.includes(term.slice(0, 5)));
      return { note, score: terms.filter(matches).length };
    })
    .filter((item) => !query.trim() || item.score > 0)
    .sort((a, b) => b.score - a.score || b.note.checkedAt.localeCompare(a.note.checkedAt));
  const selected: ProjectNote[] = [];
  let bytes = 0;
  for (const { note } of ranked) {
    const size =
      Buffer.byteLength(detailed ? JSON.stringify(note) : renderProjectNote(note), "utf8") + 1;
    if (bytes + size > budgetTokens * 3) continue;
    selected.push(note);
    bytes += size;
    if (selected.length === 4) break;
  }
  return selected;
}
