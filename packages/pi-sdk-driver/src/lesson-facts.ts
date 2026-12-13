import { createHash } from "node:crypto";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isLoopbackModel } from "./local-only.js";
import {
  ProjectNoteStore,
  referencedProjectPaths,
  selectProjectNotes,
  type ProjectNote,
} from "./project-notes.js";
import { messageText } from "./session-supervisor-utils.js";

/**
 * Micro-skill facts, MVP: a shell command that failed and a variant that worked become one
 * project note linked to the successful call. Everything here is deterministic — no extra model
 * calls, no new store, and the existing note staleness rules apply (a tool note is dropped from
 * automatic loading as soon as the workspace source changes).
 *
 * Design: docs/agent-adaptation-micro-skills.md.
 */

/** Shell tools only: their failures are about this machine, which is what a lesson can carry. */
const SHELL_TOOLS = new Set(["bash", "powershell"]);
const MAX_LESSONS_PER_RUN = 2;
const MAX_TEXT = 300;
const MIN_SIMILARITY = 0.5;
/** Credentials must never be copied into a durable note. */
const SECRET_PATTERN =
  /\b(?:sk-[A-Za-z0-9]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|Bearer\s+\S{12,}|api[_-]?key\s*=\s*\S{8,}|password\s*=\s*\S{6,})/i;

export interface LessonFact {
  readonly id: string;
  readonly text: string;
  readonly tags: readonly string[];
  /** Successful call the lesson is anchored to. */
  readonly evidenceCallId: string;
  readonly toolName: string;
  readonly checkedAt: string;
  readonly excerpt: string;
  /** The failed and working commands; scopes the note's freshness. */
  readonly commands: readonly string[];
}

interface ShellCall {
  readonly id: string;
  readonly toolName: string;
  readonly command: string;
}

interface ShellResult {
  readonly callId: string;
  readonly toolName: string;
  readonly command: string;
  readonly isError: boolean;
  readonly text: string;
  readonly checkedAt: string;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function commandOf(call: { readonly name?: unknown; readonly arguments?: unknown }): string {
  const args = object(call.arguments);
  const command = args?.command;
  return typeof command === "string" ? command.replace(/\s+/g, " ").trim() : "";
}

function intentTokens(command: string): Set<string> {
  const tokens = command
    .toLowerCase()
    .replace(/["'`]/g, " ")
    .split(/[^a-z0-9_.\-/]+/)
    .filter((token) => token.length >= 3);
  return new Set(tokens);
}

function similarity(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

function lessonId(toolName: string, failed: string, worked: string): string {
  const digest = createHash("sha256").update(`${toolName}\n${failed}\n${worked}`).digest("hex");
  return `lesson-${digest.slice(0, 12)}`;
}

function firstLine(text: string, limit: number): string {
  const line = text.split(/\r?\n/).find((row) => row.trim()) ?? text;
  return line.replace(/\s+/g, " ").trim().slice(0, limit);
}

/**
 * Walks one branch and returns at most one lesson per failed command that later worked in a
 * different form. Order matters: only a success after the failure counts, so a lesson can never
 * describe a fix that happened before the error.
 */
export function extractLessonFacts(branch: readonly unknown[]): LessonFact[] {
  const calls = new Map<string, ShellCall>();
  const results: ShellResult[] = [];
  for (const raw of branch) {
    const entry = object(raw);
    const message = object(entry?.message);
    if (!message) continue;
    const content = Array.isArray(message.content) ? message.content : [];
    if (message.role === "assistant") {
      for (const part of content) {
        const call = object(part);
        if (call?.type !== "toolCall" || typeof call.id !== "string") continue;
        const toolName = String(call.name ?? "");
        if (!SHELL_TOOLS.has(toolName)) continue;
        const command = commandOf(call);
        if (!command) continue;
        calls.set(call.id, { id: call.id, toolName, command });
      }
      continue;
    }
    if (message.role !== "toolResult" || typeof message.toolCallId !== "string") continue;
    const call = calls.get(message.toolCallId);
    if (!call) continue;
    results.push({
      callId: call.id,
      toolName: call.toolName,
      command: call.command,
      isError: message.isError === true,
      text: messageText(message as unknown as Record<string, unknown>).slice(0, 600),
      checkedAt:
        typeof entry?.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp))
          ? entry.timestamp
          : new Date().toISOString(),
    });
  }

  const lessons = new Map<string, LessonFact>();
  const failures: ShellResult[] = [];
  for (const current of results) {
    if (current.isError) {
      failures.push(current);
      continue;
    }
    for (const failure of failures) {
      if (failure.toolName !== current.toolName) continue;
      if (failure.command === current.command) continue;
      const similarityScore = similarity(
        intentTokens(failure.command),
        intentTokens(current.command),
      );
      if (similarityScore < MIN_SIMILARITY) continue;
      if (SECRET_PATTERN.test(failure.command) || SECRET_PATTERN.test(current.command)) continue;
      if (failures.some((later) => later !== failure && later.callId === current.callId)) continue;
      const failed = firstLine(failure.command, 120);
      const worked = firstLine(current.command, 120);
      const reason = firstLine(failure.text, 80);
      const id = lessonId(current.toolName, failure.command, current.command);
      if (lessons.has(id)) continue;
      lessons.set(id, {
        id,
        text: `"${failed}" failed (${reason}); "${worked}" worked on this machine. Recheck before reuse.`.slice(
          0,
          MAX_TEXT,
        ),
        tags: ["lesson", current.toolName],
        evidenceCallId: current.callId,
        toolName: current.toolName,
        checkedAt: current.checkedAt,
        excerpt:
          `Failed: ${firstLine(failure.command, 100)} → Worked: ${firstLine(current.command, 100)}`.slice(
            0,
            MAX_TEXT,
          ),
        commands: [failure.command, current.command],
      });
      break;
    }
  }
  return [...lessons.values()];
}

export function lessonFactsExtension(
  root: string,
  isEnabled: () => boolean = () => true,
  onSaved?: (sessionId: string, note: string) => void,
): ExtensionFactory {
  return (pi) => {
    const store = new ProjectNoteStore(root);
    pi.on("agent_end", async (_event, ctx) => {
      // Read per run so the Settings toggle applies without restarting the session.
      if (!isEnabled()) return;
      if (process.env.PI_GUI_LESSON_FACTS === "0") return;
      if (!ctx.model || !isLoopbackModel(ctx.model)) return;
      try {
        const branch = ctx.sessionManager.getBranch();
        const facts = extractLessonFacts(branch).slice(0, MAX_LESSONS_PER_RUN);
        const existing = facts.length > 0 ? await store.read() : [];
        let savedAny = false;
        for (const fact of facts) {
          const saved = existing.find((note) => note.id === fact.id);
          if (saved?.text === fact.text) continue;
          const paths = await referencedProjectPaths(root, fact.commands);
          const note: ProjectNote = {
            id: fact.id,
            text: fact.text,
            tags: [...fact.tags],
            checkedAt: fact.checkedAt,
            source: {
              kind: "tool",
              id: fact.evidenceCallId,
              toolName: fact.toolName,
              excerpt: fact.excerpt,
              ...(fact.commands[1] ? { workingCommand: fact.commands[1] } : {}),
              fingerprintKind: paths.length > 0 ? "paths" : "none",
              ...(paths.length > 0 ? { paths } : {}),
            },
          };
          await store.put(note);
          savedAny = true;
        }
        if (savedAny) onSaved?.(ctx.sessionManager.getSessionId(), facts[0]?.text ?? "lesson");
        const prompt = [...branch]
          .reverse()
          .find(
            (entry) =>
              entry.type === "message" && (entry.message as { role?: string }).role === "user",
          );
        const promptText =
          prompt && prompt.type === "message"
            ? messageText(prompt.message as Record<string, unknown>)
            : "";
        if (promptText) {
          const current = await store.readCurrent();
          const selected = selectProjectNotes(current, promptText, 512);
          const commands = new Set(
            branch
              .filter((entry) => entry.type === "message")
              .flatMap((entry) => {
                const message = (entry as { message?: { content?: unknown } }).message;
                return Array.isArray(message?.content)
                  ? message.content
                      .filter((part) => part && typeof part === "object")
                      .map((part) => part as { type?: string; arguments?: { command?: unknown } })
                      .filter((part) => part.type === "toolCall")
                      .map((part) =>
                        typeof part.arguments?.command === "string"
                          ? part.arguments.command.replace(/\s+/g, " ").trim()
                          : "",
                      )
                  : [];
              })
              .filter(Boolean),
          );
          const helped = selected
            .filter(
              (note) =>
                note.source.kind === "tool" &&
                note.source.workingCommand !== undefined &&
                commands.has(note.source.workingCommand.replace(/\s+/g, " ").trim()),
            )
            .map((note) => note.id);
          if (helped.length > 0) await store.recordUsage([], helped, new Date().toISOString());
        }
      } catch {
        // Learning must never break a run; a skipped lesson is re-derived from the next branch.
      }
    });
  };
}
