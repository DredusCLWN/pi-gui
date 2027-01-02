/**
 * Cost-aware summary of task-suite rows. Deterministic, no model call.
 *
 * Fresh and cached input tokens are counted separately: with prefix caching
 * (loopback) and cached input (cloud) they have different prices, so a single
 * summed token number cannot be read as "savings". The summary therefore keeps
 * input / cacheRead / output / wallMs apart and never claims money savings.
 */

/** @typedef {{ input?: number, cacheRead?: number, output?: number, wallMs?: number, tokens?: number, passed?: boolean, task?: string, procedureHits?: number, procedureFallbacks?: number }} CostRow */

const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Median of numeric values (even count → mean of the middle two); 0 when empty. */
export function median(values) {
  const sorted = values
    .filter((value) => typeof value === "number" && Number.isFinite(value))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : sorted[middle];
}

/**
 * @param {readonly CostRow[]} rows
 */
export function summarizeCost(rows) {
  const input = rows.map((row) => number(row.input));
  const cacheRead = rows.map((row) => number(row.cacheRead));
  const output = rows.map((row) => number(row.output));
  const wallMs = rows.map((row) => number(row.wallMs));
  const totalInput = input.reduce((sum, value) => sum + value, 0);
  const totalCacheRead = cacheRead.reduce((sum, value) => sum + value, 0);
  const totalOutput = output.reduce((sum, value) => sum + value, 0);
  const totalWallMs = wallMs.reduce((sum, value) => sum + value, 0);
  const cacheHitRate =
    totalInput + totalCacheRead > 0 ? totalCacheRead / (totalInput + totalCacheRead) : 0;
  const passed = rows.filter((row) => row.passed === true).length;
  const procedureHits = rows.reduce((sum, row) => sum + number(row.procedureHits), 0);
  const procedureFallbacks = rows.reduce((sum, row) => sum + number(row.procedureFallbacks), 0);
  return {
    tasks: rows.length,
    passed,
    /** Summed token count kept for compatibility; read the split fields instead. */
    totalTokens: totalInput + totalCacheRead + totalOutput,
    totalInput,
    totalCacheRead,
    totalOutput,
    totalWallMs,
    medianInput: median(input),
    medianCacheRead: median(cacheRead),
    medianOutput: median(output),
    medianWallMs: median(wallMs),
    cacheHitRate,
    procedureHits,
    procedureFallbacks,
    /** True only when every row carried an explicit cacheRead field. */
    cacheBreakdownAvailable:
      rows.length > 0 && rows.every((row) => typeof row.cacheRead === "number"),
  };
}

/**
 * One-line human summary with split fields, for logs and reports.
 * @param {ReturnType<typeof summarizeCost>} summary
 */
export function formatCostSummary(summary) {
  return (
    `tasks=${summary.tasks} passed=${summary.passed} ` +
    `input=${summary.totalInput} cacheRead=${summary.totalCacheRead} output=${summary.totalOutput} ` +
    `wallMs=${summary.totalWallMs} cacheHitRate=${(summary.cacheHitRate * 100).toFixed(1)}% ` +
    `medianInput=${summary.medianInput} medianCacheRead=${summary.medianCacheRead} ` +
    `medianOutput=${summary.medianOutput} medianWallMs=${summary.medianWallMs} ` +
    `procedureHits=${summary.procedureHits} procedureFallbacks=${summary.procedureFallbacks}`
  );
}
