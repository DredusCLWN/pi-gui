/**
 * Deterministic procedures (recipes) compiled from confirmed successful runs.
 * No model call is involved: a procedure is recorded only from explicit
 * evidence (commands that closed a task) and replayed explicitly, falling
 * back to the ordinary agent on any mismatch or uncertainty.
 */

export type ProcedureSource = "user" | "verified-run";

export interface ProcedureRecord {
  readonly id: string;
  readonly intent: string;
  readonly commands: readonly string[];
  readonly tags: readonly string[];
  /** Stable identity of the intent; a newer record replaces the old one. */
  readonly intentKey: string;
  readonly source: ProcedureSource;
  readonly checkedAt: string;
  /** Number of confirmed successful replays. */
  readonly succeeded: number;
  /** Number of replays that ended in a mismatch or failure. */
  readonly failed: number;
  readonly lastUsedAt?: string;
}

/** Procedures older than this are not replayed without fresh confirmation. */
export const PROCEDURE_FRESHNESS_MS = 1000 * 60 * 60 * 24 * 30;

/** Stable, note-safe identity of the procedure intent (matches project-note intentKey rules). */
export function procedureIntentKey(intent: string, commands: readonly string[]): string {
  const normalized = intent.trim().toLowerCase();
  const slug =
    normalized
      .replace(/[^a-z0-9:_+,-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "intent";
  let hash = 0;
  for (const char of `${normalized}|${commands.join("&&")}`)
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `${slug}:${hash.toString(16)}`;
}

export interface ProcedureGateInput {
  readonly candidate: ProcedureRecord;
  /** Results of replaying the candidate on the fixed verification set. */
  readonly results: readonly { readonly task: string; readonly passed: boolean }[];
  readonly baseline: { readonly passed: number; readonly total: number };
}

export interface ProcedureGateDecision {
  readonly accepted: boolean;
  readonly reason: string;
}

/**
 * Automatic gate for a proposed procedure: it is accepted only when every task
 * of the fixed set passes and the baseline does not regress. Any failure —
 * including one unknown task — rejects the change; rollback is the default.
 */
export function gateProcedure(input: ProcedureGateInput): ProcedureGateDecision {
  const { candidate, results, baseline } = input;
  if (!candidate.commands.length || candidate.commands.some((command) => !command.trim()))
    return { accepted: false, reason: "procedure has no usable commands" };
  if (results.length === 0)
    return { accepted: false, reason: "no verification results: nothing to gate" };
  const failed = results.filter((result) => !result.passed);
  if (failed.length > 0)
    return {
      accepted: false,
      reason: `regression on ${failed.map((result) => result.task).join(", ")}; rollback`,
    };
  if (results.length < baseline.total)
    return {
      accepted: false,
      reason: `covered ${results.length}/${baseline.total} baseline tasks; incomplete gate`,
    };
  return { accepted: true, reason: "all fixed-set tasks pass and baseline does not regress" };
}

/** Deterministic confidence: ratio of confirmed successes to all replays. */
export function procedureConfidence(record: ProcedureRecord): number {
  const total = record.succeeded + record.failed;
  if (total === 0) return 0;
  return record.succeeded / total;
}

/** Deterministic rollback: replaying a recorded procedure rolls back to the prior record. */
export function rollbackProcedure(
  current: ProcedureRecord,
  prior: ProcedureRecord,
): ProcedureRecord {
  return {
    ...prior,
    ...(current.lastUsedAt !== undefined ? { lastUsedAt: current.lastUsedAt } : {}),
  };
}

/** Deterministic conflict resolution by intent key: newer wins over older. */
export function resolveProcedures(records: readonly ProcedureRecord[]): ProcedureRecord[] {
  const byKey = new Map<string, ProcedureRecord>();
  for (const record of records) {
    const existing = byKey.get(record.intentKey);
    if (!existing || record.checkedAt > existing.checkedAt) byKey.set(record.intentKey, record);
  }
  return [...byKey.values()].sort((left, right) => left.intentKey.localeCompare(right.intentKey));
}

export function procedureIsFresh(record: ProcedureRecord, now: number): boolean {
  const checked = Date.parse(record.checkedAt);
  if (!Number.isFinite(checked)) return false;
  return now - checked <= PROCEDURE_FRESHNESS_MS && now >= checked - 60_000;
}

export interface ProcedureReplay {
  readonly record: ProcedureRecord;
  readonly reason: string;
}

/**
 * Deterministic lookup: a procedure is replayed only when the intent key
 * matches exactly, it is fresh, confidence is at least the threshold, and the
 * caller explicitly asked for replay. Otherwise `undefined` means fall back
 * to the ordinary agent.
 */
export function selectProcedure(
  records: readonly ProcedureRecord[],
  intentKey: string,
  now: number,
  options: { readonly explicitReplay: boolean; readonly minConfidence?: number },
): ProcedureReplay | undefined {
  if (!options.explicitReplay) return undefined;
  const minConfidence = options.minConfidence ?? 0.5;
  const record = records.find((candidate) => candidate.intentKey === intentKey);
  if (!record) return undefined;
  if (!procedureIsFresh(record, now)) return undefined;
  if (procedureConfidence(record) < minConfidence) return undefined;
  return { record, reason: `replaying verified procedure ${record.id}` };
}

/** Deterministic update after a replay: success increments, failure marks the drop. */
export function recordProcedureReplay(
  record: ProcedureRecord,
  succeeded: boolean,
  at: string,
): ProcedureRecord {
  return {
    ...record,
    succeeded: record.succeeded + (succeeded ? 1 : 0),
    failed: record.failed + (succeeded ? 0 : 1),
    lastUsedAt: at,
    checkedAt: succeeded ? at : record.checkedAt,
  };
}

/** Compiles a procedure from a confirmed verification run; nothing is inferred. */
export function compileProcedure(input: {
  readonly intent: string;
  readonly commands: readonly string[];
  readonly tags?: readonly string[];
  readonly checkedAt: string;
}): ProcedureRecord {
  const intent = input.intent.trim().slice(0, 200);
  const commands = [...new Set(input.commands.map((command) => command.trim()).filter(Boolean))];
  const intentKey = procedureIntentKey(intent, commands);
  let hash = 0;
  for (const char of intentKey) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return {
    id: `proc-${hash.toString(16)}`,
    intent,
    commands,
    tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
    intentKey,
    source: "verified-run",
    checkedAt: input.checkedAt,
    succeeded: 1,
    failed: 0,
  };
}
