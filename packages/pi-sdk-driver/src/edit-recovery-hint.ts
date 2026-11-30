import { readFile, stat } from "node:fs/promises";
import * as path from "node:path";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isLoopbackModel } from "./local-only.js";

/**
 * One short recovery hint for a failed `edit`: when the replacement text is already
 * present in the file, the edit was likely applied before, and re-reading or
 * re-applying wastes local-model turns. Detection is read-only and conservative;
 * anything ambiguous keeps the original Pi error untouched.
 */

const MAX_HINT_FILE_BYTES = 1_000_000;
const SINGLE_NOT_FOUND = "Could not find the exact text in ";
const EDIT_INDEX_PATTERN = /Could not find edits\[(\d+)\] in /;
/** Below this length a whitespace-collapsed match is too easy to hit by accident. */
const MIN_FUZZY_LENGTH = 40;

const normalize = (text: string): string => text.replace(/\r\n/g, "\n");
const collapse = (text: string): string => normalize(text).replace(/\s+/g, " ").trim();

function textOf(content: readonly unknown[]): string {
  const part = content.find((item) => (item as { type?: string })?.type === "text");
  return typeof (part as { text?: unknown })?.text === "string"
    ? ((part as { text: string }).text)
    : "";
}

export const editRecoveryHintExtension: ExtensionFactory = (pi) => {
  pi.on("tool_result", async (event, ctx) => {
    if (event.toolName !== "edit" || !event.isError) return;
    if (!ctx.model || !isLoopbackModel(ctx.model)) return;
    const original = textOf(event.content);
    const editIndex = original.includes(SINGLE_NOT_FOUND)
      ? 0
      : Number(EDIT_INDEX_PATTERN.exec(original)?.[1] ?? Number.NaN);
    if (!Number.isInteger(editIndex)) return;
    const input = event.input as { path?: unknown; edits?: unknown };
    if (typeof input.path !== "string" || !Array.isArray(input.edits)) return;
    const edit = input.edits[editIndex] as { oldText?: unknown; newText?: unknown } | undefined;
    if (typeof edit?.oldText !== "string" || typeof edit?.newText !== "string") return;

    const label = original.includes(SINGLE_NOT_FOUND)
      ? "This edit"
      : `edits[${editIndex}]`;
    let file: string;
    try {
      const absolute = path.resolve(ctx.cwd, input.path);
      if ((await stat(absolute)).size > MAX_HINT_FILE_BYTES) return;
      file = normalize(await readFile(absolute, "utf8"));
    } catch {
      return; // Unreadable file: the original error already says what it can.
    }
    if (file.includes(normalize(edit.oldText))) return; // Contradictory; do not guess.
    const replacement = normalize(edit.newText);
    const alreadyApplied =
      file.includes(replacement) ||
      (replacement.length >= MIN_FUZZY_LENGTH &&
        collapse(file).includes(collapse(replacement)));
    if (!alreadyApplied) return;
    return {
      content: [
        ...event.content,
        {
          type: "text" as const,
          text: `Hint: ${label} replacement text is already present in the file, so the edit appears to have been applied before. Do not re-apply it; continue with the task.`,
        },
      ],
    };
  });
};
