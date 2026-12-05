/** Shape of the usage statistics persisted across all chats, independent of sessions. */

/**
 * Automated checks and fixtures spend synthetic tokens under their own provider names; "unknown"
 * is attribution that failed. Usage cards and the chart show the user's real work only.
 */
export function isAutomatedModel(model: string): boolean {
  const name = model.trim().toLowerCase();
  if (!name) return true;
  return (
    name === "unknown" ||
    name === "probe" ||
    name === "infrastructure-fixture" ||
    /(?:^|[^a-z])fixture(?:[^a-z]|$)/.test(name) ||
    /(?:^|[^a-z])probe(?:[^a-z]|$)/.test(name)
  );
}

export interface UsageDayEntry {
  readonly date: string; // YYYY-MM-DD, local
  readonly tokens: number;
  readonly byModel: Record<string, number>;
}

export interface UsageStatsSnapshot {
  readonly totalTokens: number;
  readonly peakDailyTokens: number;
  readonly peakDailyDate: string | null;
  readonly longestSessionMs: number;
  readonly currentStreakDays: number;
  readonly bestStreakDays: number;
  readonly sessionCount: number;
  readonly days: readonly UsageDayEntry[];
  readonly modelTotals: Record<string, number>;
  readonly generatedAt: number;
}

export interface UsageStatsPeriod {
  readonly days: readonly UsageDayEntry[];
  readonly totalTokens: number;
  readonly modelTotals: Record<string, number>;
}
