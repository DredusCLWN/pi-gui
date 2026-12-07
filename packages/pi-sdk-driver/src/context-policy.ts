/**
 * Compaction policy shared by every local-context path.
 *
 * These are measured defaults, not a hidden budget: the Auto-compaction slider and explicit
 * per-model overrides still win. Keeping the window boundary and ratios in one place stops the
 * projection, summary and tool-guidance paths from drifting apart as they are edited.
 *
 * Only local OpenAI-compatible endpoints use this projection; cloud providers keep Pi's own
 * compaction so upstream behavior and prompt caching are not rewritten here.
 */
export const SMALL_CONTEXT_WINDOW_TOKENS = 12_288;
export const SMALL_RESERVE_RATIO = 0.4;
export const LARGE_RESERVE_RATIO = 0.3;
export const SMALL_KEEP_RECENT_RATIO = 0.1;
export const LARGE_KEEP_RECENT_RATIO = 0.18;
export const SMALL_SUMMARY_EXCERPT_CHARS = 180;
export const LARGE_SUMMARY_EXCERPT_CHARS = 440;

/** A missing or non-positive window is unknown, not small. */
export function isSmallContextWindow(contextWindow: number): boolean {
  return contextWindow > 0 && contextWindow <= SMALL_CONTEXT_WINDOW_TOKENS;
}

export function compactionDefaults(contextWindow: number): {
  reserveTokens: number;
  keepRecentTokens: number;
} {
  const small = isSmallContextWindow(contextWindow);
  return {
    reserveTokens: Math.ceil(contextWindow * (small ? SMALL_RESERVE_RATIO : LARGE_RESERVE_RATIO)),
    keepRecentTokens: Math.floor(
      contextWindow * (small ? SMALL_KEEP_RECENT_RATIO : LARGE_KEEP_RECENT_RATIO),
    ),
  };
}

export function summaryExcerptChars(contextWindow: number): number {
  return isSmallContextWindow(contextWindow)
    ? SMALL_SUMMARY_EXCERPT_CHARS
    : LARGE_SUMMARY_EXCERPT_CHARS;
}

/**
 * Measured exception: this model slowed down and repeated itself when assistant
 * `reasoning_content` history was resent. Other models keep their reasoning history; widen this
 * set only after re-measuring, and keep the provider/id pair exact.
 */
const REASONING_HISTORY_STRIP_MODELS = new Set(["lmstudio/ternary-bonsai-2.5-27b"]);

export function stripsReasoningHistory(provider: string, modelId: string): boolean {
  return REASONING_HISTORY_STRIP_MODELS.has(`${provider}/${modelId}`);
}
