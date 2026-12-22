import type { SessionModelSelection, WorkspaceRef } from "@pi-gui/session-driver";
import {
  runOneShotModelPrompt,
  type OneShotModelDeps,
  type OneShotModelUsage,
} from "./one-shot-model.js";

export interface GenerateComposerSuggestionOptions {
  /** Bounded recent-turn text prepared by the desktop host. */
  readonly context: string;
  readonly language?: "en" | "ru";
  readonly model?: SessionModelSelection;
  readonly signal?: AbortSignal;
}

export interface ComposerSuggestionResult {
  readonly text: string;
  readonly usage?: OneShotModelUsage;
}

const MAX_COMPOSER_SUGGESTION_CONTEXT = 1600;
const MAX_COMPOSER_SUGGESTION_LENGTH = 240;
// Reasoning models spend the whole budget on a thinking block before emitting
// text, so a 96-token ceiling truncates them to no answer at all. 1024 is a
// ceiling, not a target: non-reasoning models stop after a short answer.
const MAX_COMPOSER_SUGGESTION_TOKENS = 1024;
const COMPOSER_SUGGESTION_TIMEOUT_MS = 20_000;
const COMPOSER_SUGGESTION_SYSTEM_PROMPT = [
  "Suggest one concise next user message for a coding assistant.",
  "Use the latest user's language and base it only on the conversation turn.",
  "Name concrete files, commands, or checks only when they appear in the context.",
  "Return only the message text, with no quotes, labels, markdown, or explanation.",
].join("\n");

export async function generateComposerSuggestion(
  workspace: WorkspaceRef,
  options: GenerateComposerSuggestionOptions,
  deps: OneShotModelDeps,
): Promise<ComposerSuggestionResult | null> {
  const context = options.context.trim().slice(0, MAX_COMPOSER_SUGGESTION_CONTEXT);
  if (!context || options.signal?.aborted) {
    return null;
  }

  const result = await runOneShotModelPrompt(
    workspace,
    {
      systemPrompt: COMPOSER_SUGGESTION_SYSTEM_PROMPT,
      prompt: buildComposerSuggestionPrompt(context, options.language),
      ...(options.model ? { model: options.model } : {}),
      maxTokens: MAX_COMPOSER_SUGGESTION_TOKENS,
      timeoutMs: COMPOSER_SUGGESTION_TIMEOUT_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    },
    deps,
  );
  if (!result) return null;
  const text = normalizeComposerSuggestion(result.text);
  if (!text) return null;
  return { text, ...(result.usage ? { usage: result.usage } : {}) };
}

function buildComposerSuggestionPrompt(context: string, language?: "en" | "ru"): string {
  const languageLine =
    language === "ru"
      ? "Write in Russian."
      : language === "en"
        ? "Write in English."
        : "Write in the same language as the latest user message.";
  return [
    "Suggest the next user message for this turn.",
    languageLine,
    "",
    "<conversation_turn>",
    context,
    "</conversation_turn>",
  ].join("\n");
}

function normalizeComposerSuggestion(raw: string): string | null {
  let normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  normalized = normalized.replace(/^(?:suggestion|next(?:\s+step|\s+message)?|prompt)\s*:\s*/i, "");
  normalized = normalized.replace(/^[-*•]\s+/, "").replace(/^\d+[.)]\s+/, "");
  normalized = stripWrappingQuotes(normalized);
  normalized = normalized.replace(/^`+|`+$/g, "").trim();
  if (!normalized) return null;
  if (normalized.length > MAX_COMPOSER_SUGGESTION_LENGTH) {
    normalized = `${normalized.slice(0, MAX_COMPOSER_SUGGESTION_LENGTH - 3).trimEnd()}...`;
  }
  return normalized || null;
}

function stripWrappingQuotes(value: string): string {
  let current = value.trim();
  while (current.length >= 2) {
    const first = current[0];
    const last = current[current.length - 1];
    if (
      (first === '"' && last === '"') ||
      (first === "'" && last === "'") ||
      (first === "`" && last === "`")
    ) {
      current = current.slice(1, -1).trim();
      continue;
    }
    break;
  }
  return current;
}
