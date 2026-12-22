import type { TranscriptMessage } from "../../contracts/timeline-types";

export interface ComposerSuggestionContextInput {
  readonly outcome?: string;
  readonly error?: string;
}

export interface BuiltComposerSuggestionContext {
  readonly context: string;
  readonly language: "en" | "ru";
}

const MAX_CONTEXT_CHARS = 2800;
const MAX_TRANSCRIPT_CHARS = 2400;
const MAX_USER_MESSAGE_CHARS = 800;
const MAX_ASSISTANT_MESSAGE_CHARS = 900;
const MAX_TOOL_CHARS = 220;
const MAX_ERROR_CHARS = 320;
const MAX_USER_MESSAGES = 2;

/**
 * Builds a small, tool-free summary of the latest conversation turn for the
 * post-turn suggestion call. Tool outputs are represented by their existing
 * labels/details, never by raw multi-KB payloads.
 */
export function buildComposerSuggestionContext(
  transcript: readonly TranscriptMessage[],
  input: ComposerSuggestionContextInput = {},
): BuiltComposerSuggestionContext | undefined {
  const linesNewestFirst: string[] = [];
  let transcriptChars = 0;
  let userMessages = 0;
  let latestUserText = "";

  for (let index = transcript.length - 1; index >= 0; index -= 1) {
    const item = transcript[index];
    if (!item) continue;
    if (item.kind === "message" && item.role === "user") {
      const text = compactText(item.text, MAX_USER_MESSAGE_CHARS);
      if (!text) continue;
      if (!latestUserText) latestUserText = item.text;
      const line = `User: ${text}`;
      const pushed = pushLine(
        linesNewestFirst,
        line,
        MAX_TRANSCRIPT_CHARS,
        (next) => (transcriptChars = next),
      );
      if (pushed === "full") break;
      userMessages += 1;
      if (pushed === "truncated" || userMessages >= MAX_USER_MESSAGES) break;
      continue;
    }
    if (item.kind === "message" && item.role === "assistant") {
      const text = compactText(item.text, MAX_ASSISTANT_MESSAGE_CHARS);
      if (text) {
        const pushed = pushLine(
          linesNewestFirst,
          `Assistant: ${text}`,
          MAX_TRANSCRIPT_CHARS,
          (next) => (transcriptChars = next),
        );
        if (pushed !== "added") break;
      }
      continue;
    }
    if (item.kind === "tool") {
      const detail = compactText(
        [item.label, item.detail].filter((part): part is string => Boolean(part)).join(" — "),
        MAX_TOOL_CHARS,
      );
      const pushed = pushLine(
        linesNewestFirst,
        `Tool ${item.toolName} (${item.status}): ${detail}`,
        MAX_TRANSCRIPT_CHARS,
        (next) => (transcriptChars = next),
      );
      if (pushed !== "added") break;
    }
  }

  if (userMessages === 0) {
    return undefined;
  }

  const footer: string[] = [];
  if (input.outcome) footer.push(`Turn outcome: ${compactText(input.outcome, 40)}`);
  if (input.error) footer.push(`Turn error: ${compactText(input.error, MAX_ERROR_CHARS)}`);

  const transcriptText = linesNewestFirst.reverse().join("\n");
  const context = [transcriptText, ...footer]
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_CONTEXT_CHARS);
  if (!context) return undefined;
  return { context, language: detectLanguage(latestUserText) };
}

function pushLine(
  linesNewestFirst: string[],
  line: string,
  maxChars: number,
  setChars: (chars: number) => void,
): "added" | "truncated" | "full" {
  let current = 0;
  for (const existing of linesNewestFirst) {
    current += existing.length + 1;
  }
  const remaining = maxChars - current;
  if (remaining <= 0) return "full";
  const nextLine =
    line.length <= remaining ? line : `${line.slice(0, Math.max(0, remaining - 1)).trimEnd()}…`;
  if (!nextLine) return "full";
  linesNewestFirst.push(nextLine);
  setChars(current + nextLine.length + 1);
  return line.length <= remaining ? "added" : "truncated";
}

function compactText(text: string, limit: number): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= limit) return compact;
  return `${compact.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

function detectLanguage(text: string): "en" | "ru" {
  const cyrillic = (text.match(/[А-Яа-яЁё]/g) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return cyrillic > 0 && cyrillic >= latin * 0.33 ? "ru" : "en";
}
