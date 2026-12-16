/**
 * Pure accounting for micro-skill benchmarks.
 *
 * Cache-weighted tokens are a transparent, configurable cost model, not a billing claim:
 * providers discount cache reads and may charge a premium for cache writes. Raw token totals
 * are always reported next to the weighted number so a reader can re-price the same runs.
 */
export const DEFAULT_CACHE_WEIGHTS = {
  input: 1,
  cacheRead: 0.1,
  cacheWrite: 1.25,
  output: 1,
};

export function summarizeCalls(calls, weights = DEFAULT_CACHE_WEIGHTS) {
  const totals = { calls: calls.length, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  for (const call of calls) {
    totals.input += Number(call.input ?? 0);
    totals.cacheRead += Number(call.cacheRead ?? 0);
    totals.cacheWrite += Number(call.cacheWrite ?? 0);
    totals.output += Number(call.output ?? 0);
  }
  const rawTokens = totals.input + totals.cacheRead + totals.cacheWrite + totals.output;
  const cacheWeightedTokens =
    totals.input * weights.input +
    totals.cacheRead * weights.cacheRead +
    totals.cacheWrite * weights.cacheWrite +
    totals.output * weights.output;
  return { ...totals, rawTokens, cacheWeightedTokens };
}

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function numeric(row, key) {
  return Number(row?.[key] ?? 0);
}

export function summarizeRows(rows, weights = DEFAULT_CACHE_WEIGHTS) {
  const byArm = new Map();
  for (const row of rows) {
    const arm = row.arm ?? "unknown";
    const cell = byArm.get(arm) ?? [];
    cell.push(row);
    byArm.set(arm, cell);
  }
  const arms = {};
  for (const [arm, cell] of byArm) {
    const cost = cell.map((row) => {
      const input = numeric(row, "input");
      const cacheRead = numeric(row, "cacheRead");
      const cacheWrite = numeric(row, "cacheWrite");
      const output = numeric(row, "output");
      return {
        rawTokens: numeric(row, "rawTokens") || input + cacheRead + cacheWrite + output,
        cacheWeightedTokens:
          numeric(row, "cacheWeightedTokens") ||
          input * weights.input +
            cacheRead * weights.cacheRead +
            cacheWrite * weights.cacheWrite +
            output * weights.output,
      };
    });
    arms[arm] = {
      runs: cell.length,
      passed: cell.filter((row) => row.passed).length,
      accuracy: mean(cell.map((row) => (row.passed ? 1 : 0))),
      calls: mean(cell.map((row) => numeric(row, "calls"))),
      toolCalls: mean(cell.map((row) => numeric(row, "toolCalls"))),
      toolErrors: mean(cell.map((row) => numeric(row, "toolErrors"))),
      rawTokens: mean(cost.map((entry) => entry.rawTokens)),
      cacheWeightedTokens: mean(cost.map((entry) => entry.cacheWeightedTokens)),
      applied: mean(cell.map((row) => numeric(row, "applied"))),
      helped: mean(cell.map((row) => numeric(row, "helped"))),
      notes: mean(cell.map((row) => numeric(row, "notesCount"))),
      noteBytes: mean(cell.map((row) => numeric(row, "notesBytes"))),
      wallMs: mean(cell.map((row) => numeric(row, "wallMs"))),
    };
  }
  return { weights, arms };
}

/**
 * Accumulation accounting for a fixed sequence of steps run per rep. The first step is the
 * price of learning (cold cache, notes may be written); later steps are what the accumulated
 * notes cost or save. Total per-rep cost is the sum across steps, not a per-row mean.
 */
export function summarizeAccumulation(rows, weights = DEFAULT_CACHE_WEIGHTS) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.arm ?? "unknown"}|${row.model ?? "unknown"}`;
    const group = groups.get(key) ?? {
      arm: row.arm ?? "unknown",
      model: row.model ?? "unknown",
      rows: [],
    };
    group.rows.push(row);
    groups.set(key, group);
  }
  const summaries = [];
  for (const group of groups.values()) {
    const repIds = [...new Set(group.rows.map((row) => row.rep))];
    const stepIds = [...new Set(group.rows.map((row) => row.stepId))];
    const firstStepId = stepIds[0];
    const costOf = (row) => {
      const input = numeric(row, "input");
      const cacheRead = numeric(row, "cacheRead");
      const cacheWrite = numeric(row, "cacheWrite");
      const output = numeric(row, "output");
      return {
        raw: input + cacheRead + cacheWrite + output,
        weighted:
          input * weights.input +
          cacheRead * weights.cacheRead +
          cacheWrite * weights.cacheWrite +
          output * weights.output,
      };
    };
    const perRep = repIds.map((rep) => {
      const repRows = group.rows.filter((row) => row.rep === rep);
      const ordered = [...repRows].sort(
        (left, right) => stepIds.indexOf(left.stepId) - stepIds.indexOf(right.stepId),
      );
      const first = ordered.find((row) => row.stepId === firstStepId);
      const later = ordered.filter((row) => row.stepId !== firstStepId);
      return {
        rep,
        passed: repRows.every((row) => row.passed),
        totalRaw: repRows.reduce((sum, row) => sum + costOf(row).raw, 0),
        totalWeighted: repRows.reduce((sum, row) => sum + costOf(row).weighted, 0),
        firstRaw: first ? costOf(first).raw : 0,
        firstWeighted: first ? costOf(first).weighted : 0,
        laterRaw: mean(later.map((row) => costOf(row).raw)),
        laterWeighted: mean(later.map((row) => costOf(row).weighted)),
        applied: repRows.reduce((sum, row) => sum + numeric(row, "applied"), 0),
        helped: repRows.reduce((sum, row) => sum + numeric(row, "helped"), 0),
        notes: numeric(ordered[ordered.length - 1], "notesCount"),
        noteBytes: numeric(ordered[ordered.length - 1], "notesBytes"),
      };
    });
    summaries.push({
      arm: group.arm,
      model: group.model,
      reps: repIds.length,
      steps: stepIds,
      accuracy: mean(perRep.map((entry) => (entry.passed ? 1 : 0))),
      totalRawTokens: mean(perRep.map((entry) => entry.totalRaw)),
      totalCacheWeightedTokens: mean(perRep.map((entry) => entry.totalWeighted)),
      firstStepRawTokens: mean(perRep.map((entry) => entry.firstRaw)),
      firstStepCacheWeightedTokens: mean(perRep.map((entry) => entry.firstWeighted)),
      laterStepRawTokens: mean(perRep.map((entry) => entry.laterRaw)),
      laterStepCacheWeightedTokens: mean(perRep.map((entry) => entry.laterWeighted)),
      applied: mean(perRep.map((entry) => entry.applied)),
      helped: mean(perRep.map((entry) => entry.helped)),
      finalNotes: mean(perRep.map((entry) => entry.notes)),
      finalNoteBytes: mean(perRep.map((entry) => entry.noteBytes)),
    });
  }
  const compared = [];
  for (const model of [...new Set(summaries.map((entry) => entry.model))]) {
    const control = summaries.find((entry) => entry.model === model && entry.arm === "control");
    const learn = summaries.find((entry) => entry.model === model && entry.arm === "learn");
    if (!control || !learn) continue;
    compared.push({
      model,
      accuracyDelta: learn.accuracy - control.accuracy,
      totalRawDelta: learn.totalRawTokens - control.totalRawTokens,
      totalCacheWeightedDelta: learn.totalCacheWeightedTokens - control.totalCacheWeightedTokens,
      laterRawDelta: learn.laterStepRawTokens - control.laterStepRawTokens,
      laterCacheWeightedDelta:
        learn.laterStepCacheWeightedTokens - control.laterStepCacheWeightedTokens,
      accumulationOverheadRaw: learn.firstStepRawTokens - control.firstStepRawTokens,
      accumulationOverheadCacheWeighted:
        learn.firstStepCacheWeightedTokens - control.firstStepCacheWeightedTokens,
      finalNotesDelta: learn.finalNotes - control.finalNotes,
    });
  }
  return { weights, models: summaries, compared };
}

const round = (value) => Math.round(Number(value) * 100) / 100;

export function formatAccumulationSummary(summary) {
  const lines = [
    `cache weights: input=${summary.weights.input} cacheRead=${summary.weights.cacheRead} cacheWrite=${summary.weights.cacheWrite} output=${summary.weights.output}`,
    "arm | model | reps | accuracy | total raw | total cache-weighted | first raw | first weighted | later raw/step | later weighted/step | applied | helped | final notes/bytes",
  ];
  for (const entry of summary.models) {
    lines.push(
      `${entry.arm} | ${entry.model} | ${entry.reps} | ${round(entry.accuracy)} | ${round(entry.totalRawTokens)} | ${round(entry.totalCacheWeightedTokens)} | ${round(entry.firstStepRawTokens)} | ${round(entry.firstStepCacheWeightedTokens)} | ${round(entry.laterStepRawTokens)} | ${round(entry.laterStepCacheWeightedTokens)} | ${round(entry.applied)} | ${round(entry.helped)} | ${round(entry.finalNotes)}/${round(entry.finalNoteBytes)}`,
    );
  }
  for (const delta of summary.compared) {
    lines.push(
      `learn - control (${delta.model}): accuracy ${round(delta.accuracyDelta)}, total raw ${round(delta.totalRawDelta)}, total weighted ${round(delta.totalCacheWeightedDelta)}, later per-step raw ${round(delta.laterRawDelta)}, later per-step weighted ${round(delta.laterCacheWeightedDelta)}, accumulation overhead raw ${round(delta.accumulationOverheadRaw)}, weighted ${round(delta.accumulationOverheadCacheWeighted)}, notes ${round(delta.finalNotesDelta)}`,
    );
  }
  return lines.join("\n");
}
