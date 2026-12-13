import { createHash } from "node:crypto";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isLoopbackModel } from "./local-only.js";
import { ProjectNoteStore, type ProjectNote } from "./project-notes.js";
import { messageText } from "./session-supervisor-utils.js";

/**
 * Micro-skill recipes, MVP: a completed request whose work ended with a real verification
 * command becomes one short note — "for a request like this, this is how the project was
 * checked". Deterministic, no model calls, and the fact is a normal project note, so the note
 * staleness rules and the injection budget apply unchanged.
 *
 * Recipes stay in the notes store rather than `.pi/skills`: a generated recipe is a command
 * sequence, not prose, and hand-written skills keep their existing `/skill` flow.
 */

const MAX_RECIPES = 8;
const MAX_TEXT = 300;
const RECIPE_TAG = "recipe";
const MAX_COMMANDS = 3;
const SUMMARY_LENGTH = 80;
const SECRET_PATTERN =
  /\b(?:sk-[A-Za-z0-9]{10,}|gh[pousr]_[A-Za-z0-9]{20,}|Bearer\s+\S{12,}|api[_-]?key\s*=\s*\S{8,}|password\s*=\s*\S{6,})/i;
/** Commands whose success means "this checks the project": they are worth repeating. */
const VERIFICATION_COMMAND =
  /\b(?:pnpm|npm|yarn|bun|cargo|go|dotnet|pytest|vitest|jest|playwright)\b[^\n]*\b(?:test|build|check|typecheck|lint|e2e)\b/i;

export interface RecipeFact {
  readonly id: string;
  readonly text: string;
  readonly tags: readonly string[];
  readonly evidenceCallId: string;
  readonly checkedAt: string;
  readonly excerpt: string;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function commandOf(call: { readonly name?: unknown; readonly arguments?: unknown }): string {
  const args = object(call.arguments);
  const command = args?.command;
  return typeof command === "string" ? command.replace(/\s+/g, " ").trim() : "";
}

function summaryOf(prompt: string): string {
  const line = prompt.replace(/\s+/g, " ").trim();
  return line.length > SUMMARY_LENGTH ? `${line.slice(0, SUMMARY_LENGTH - 1)}…` : line;
}

/** One recipe per verified request: the last user prompt plus the checks that closed it. */
export function extractRecipeFacts(branch: readonly unknown[]): RecipeFact[] {
  let lastUserIndex = -1;
  let prompt = "";
  for (let index = 0; index < branch.length; index += 1) {
    const message = object(object(branch[index])?.message);
    if (message?.role !== "user") continue;
    const text = messageText(message as unknown as Record<string, unknown>)
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    lastUserIndex = index;
    prompt = text;
  }
  if (lastUserIndex === -1 || !prompt || SECRET_PATTERN.test(prompt)) return [];

  const calls = new Map<string, { name: string; command: string; check: string }>();
  const checks: { callId: string; command: string; checkedAt: string }[] = [];
  let endedInError = false;
  for (let index = 0; index < branch.length; index += 1) {
    const entry = object(branch[index]);
    const message = object(entry?.message);
    if (!message) continue;
    if (message.role === "assistant") {
      for (const part of Array.isArray(message.content) ? message.content : []) {
        const call = object(part);
        if (call?.type !== "toolCall" || typeof call.id !== "string") continue;
        const check = object(call.arguments)?.check;
        calls.set(call.id, {
          name: String(call.name ?? ""),
          command: commandOf(call),
          check: typeof check === "string" ? check : "",
        });
      }
      if (
        index > lastUserIndex &&
        typeof message.stopReason === "string" &&
        message.stopReason === "error"
      )
        endedInError = true;
      continue;
    }
    if (message.role !== "toolResult" || typeof message.toolCallId !== "string") continue;
    if (index <= lastUserIndex || message.isError) continue;
    const call = calls.get(message.toolCallId);
    if (!call) continue;
    const verification =
      call.name === "project_verify" ? `project_verify ${call.check}`.trim() : call.command;
    if (!verification) continue;
    if (call.name !== "project_verify" && !VERIFICATION_COMMAND.test(verification)) continue;
    checks.push({
      callId: message.toolCallId,
      command: verification,
      checkedAt:
        typeof entry?.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp))
          ? entry.timestamp
          : new Date().toISOString(),
    });
  }
  if (!checks.length || endedInError) return [];

  const unique: { callId: string; command: string; checkedAt: string }[] = [];
  for (const check of checks) {
    if (unique.some((entry) => entry.command === check.command)) continue;
    unique.push(check);
  }
  const chosen = unique.slice(-MAX_COMMANDS);
  const digest = createHash("sha256")
    .update(chosen.map((check) => check.command).join("\n"))
    .digest("hex");
  const sequence = chosen.map((check) => check.command).join("; ");
  return [
    {
      id: `recipe-${digest.slice(0, 12)}`,
      text: `For "${summaryOf(prompt)}" these checks worked: ${sequence}`.slice(0, MAX_TEXT),
      tags: [RECIPE_TAG, "verification"],
      evidenceCallId: chosen[chosen.length - 1]!.callId,
      checkedAt: chosen[chosen.length - 1]!.checkedAt,
      excerpt: sequence.slice(0, MAX_TEXT),
    },
  ];
}

export function recipeFactsExtension(
  root: string,
  isEnabled: () => boolean = () => true,
  onSaved?: (sessionId: string, note: string) => void,
): ExtensionFactory {
  return (pi) => {
    const store = new ProjectNoteStore(root);
    pi.on("agent_end", async (_event, ctx) => {
      if (!isEnabled()) return;
      if (process.env.PI_GUI_RECIPE_FACTS === "0") return;
      if (!ctx.model || !isLoopbackModel(ctx.model)) return;
      try {
        const fact = extractRecipeFacts(ctx.sessionManager.getBranch())[0];
        if (!fact) return;
        const existing = await store.read();
        const same = existing.find((note) => note.id === fact.id);
        if (same?.text === fact.text) return;
        const note: ProjectNote = {
          id: fact.id,
          text: fact.text,
          tags: [...fact.tags],
          checkedAt: fact.checkedAt,
          source: {
            kind: "tool",
            id: fact.evidenceCallId,
            toolName: "project_verify",
            excerpt: fact.excerpt,
            // Recipes are command sequences; they do not name one file to fingerprint.
            fingerprintKind: "none",
          },
        };
        // Keep a bounded set: the oldest recipe leaves before the new one arrives.
        const recipes = existing
          .filter((entry) => entry.tags.includes(RECIPE_TAG) && entry.id !== fact.id)
          .sort((left, right) => left.checkedAt.localeCompare(right.checkedAt));
        for (const old of recipes.slice(0, Math.max(0, recipes.length - (MAX_RECIPES - 1))))
          await store.remove(old.id);
        await store.put(note);
        onSaved?.(ctx.sessionManager.getSessionId(), note.text);
      } catch {
        // Learning must never break a run.
      }
    });
  };
}
