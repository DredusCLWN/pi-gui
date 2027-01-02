/** Deterministic cost breakdown: input, output and cache-read tokens stay separate. */
export interface UsageCostSplit {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
}

export interface UsageCostCounts {
  readonly input?: number;
  readonly output?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

/** Token split for one day from raw usage counts (no weighting, no estimates). */
export function costSplitOf(counts: UsageCostCounts | undefined): UsageCostSplit {
  return {
    inputTokens: Math.max(0, counts?.input ?? 0),
    outputTokens: Math.max(0, counts?.output ?? 0),
    cacheReadTokens: Math.max(0, counts?.cacheRead ?? 0),
  };
}

/** Adds two splits field by field. */
export function addCostSplit(left: UsageCostSplit, right: UsageCostSplit): UsageCostSplit {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
  };
}

/** Share of tokens served from the cache, 0 when nothing was spent. */
export function cacheSharePercent(split: UsageCostSplit): number {
  const total = split.inputTokens + split.outputTokens + split.cacheReadTokens;
  if (total <= 0) return 0;
  return Math.round((split.cacheReadTokens / total) * 100);
}
