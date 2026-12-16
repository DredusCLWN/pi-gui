/**
 * Deterministic gates for the offline harness-evolution loop. They take result rows that are
 * already produced by the micro-skill benchmark and reuse the same paired promotion rule.
 */
import { pairedScores, promotionDecision } from "../micro-skill-bench/metrics.mjs";

function finite(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function distinctReps(rows) {
  return new Set(rows.map((row) => row.rep)).size;
}

/** Evidence requirements before any statistical decision is trusted. */
export function evidenceViolations(baselineRows, candidateRows, options = {}) {
  const minReps = options.minReps ?? 3;
  const requireHeldout = options.requireHeldout ?? true;
  const violations = [];
  if (!Array.isArray(baselineRows) || baselineRows.length === 0)
    violations.push("baseline has no result rows");
  if (!Array.isArray(candidateRows) || candidateRows.length === 0)
    violations.push("candidate has no result rows");
  if (violations.length > 0) return { violations, rows: { baseline: [], candidate: [] } };
  const pick = (rows) =>
    requireHeldout ? rows.filter((row) => row.split === "heldout") : rows.slice();
  const baseline = pick(baselineRows);
  const candidate = pick(candidateRows);
  if (requireHeldout && baseline.length === 0) violations.push("baseline has no held-out rows");
  if (requireHeldout && candidate.length === 0) violations.push("candidate has no held-out rows");
  for (const [label, rows] of [
    ["baseline", baseline],
    ["candidate", candidate],
  ]) {
    const groups = new Map();
    for (const row of rows) {
      const key = `${row.model ?? "unknown"}|${row.task ?? row.stepId ?? "unknown"}`;
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
    for (const [key, group] of groups) {
      const reps = distinctReps(group);
      if (reps < minReps)
        violations.push(
          `${label} ${key} has ${reps} rep(s); need at least ${minReps} repeated runs`,
        );
    }
  }
  if (baseline.length > 0 && candidate.length > 0) {
    const modelSet = (rows) => new Set(rows.map((row) => row.model).filter(Boolean));
    const baseModels = modelSet(baseline);
    const candModels = modelSet(candidate);
    if (![...baseModels].some((model) => candModels.has(model)))
      violations.push("baseline and candidate have no common model");
  }
  return { violations, rows: { baseline, candidate } };
}

function costCheck(baselineRows, candidateRows, decision, options) {
  const maxCostRatio = options.maxCacheWeightedCostRatio ?? 0.5;
  if (!finite(maxCostRatio) || maxCostRatio < 0)
    return ["maxCacheWeightedCostRatio must be non-negative"];
  const baselineMean = mean(baselineRows.map((row) => Number(row.cacheWeightedTokens ?? 0)));
  const candidateMean = mean(candidateRows.map((row) => Number(row.cacheWeightedTokens ?? 0)));
  if (
    baselineRows.some((row) => !finite(Number(row.cacheWeightedTokens ?? NaN))) ||
    candidateRows.some((row) => !finite(Number(row.cacheWeightedTokens ?? NaN)))
  )
    return ["full cost accounting requires cacheWeightedTokens on every row"];
  const ratio =
    baselineMean > 0
      ? (candidateMean - baselineMean) / baselineMean
      : candidateMean > 0
        ? Infinity
        : 0;
  if (decision && ratio > maxCostRatio)
    return [
      `cache-weighted cost overhead ${Number.isFinite(ratio) ? `${Math.round(ratio * 100)}%` : "unbounded"} exceeds maxCacheWeightedCostRatio ${maxCostRatio}`,
    ];
  return [];
}

/**
 * Offline harness gate: held-out + repeated evidence, promotionDecision over the selected
 * metric, and a bounded full-cost increase. Returns approved only when all checks pass.
 */
export function evolutionGate(options = {}) {
  const evidence = evidenceViolations(options.baselineRows, options.candidateRows, options);
  const violations = [...evidence.violations];
  const { baseline, candidate } = evidence.rows;
  if (violations.length > 0)
    return {
      approved: false,
      violations,
      decision: undefined,
      evidence: { baselineRows: baseline.length, candidateRows: candidate.length },
      cost: undefined,
      reason: violations.join("; "),
    };
  const decisionOptions = {};
  for (const key of ["metric", "minDelta", "alpha", "minPairs"])
    if (options[key] !== undefined) decisionOptions[key] = options[key];
  const decision = promotionDecision(baseline, candidate, decisionOptions);
  const baselineMean = mean(baseline.map((row) => Number(row.cacheWeightedTokens ?? 0)));
  const candidateMean = mean(candidate.map((row) => Number(row.cacheWeightedTokens ?? 0)));
  const costViolations = costCheck(baseline, candidate, decision, options);
  violations.push(...costViolations);
  return {
    approved: violations.length === 0 && decision.promoted,
    violations,
    decision,
    evidence: { baselineRows: baseline.length, candidateRows: candidate.length },
    cost: {
      baselineMeanCacheWeighted: baselineMean,
      candidateMeanCacheWeighted: candidateMean,
      ratio:
        baselineMean > 0
          ? (candidateMean - baselineMean) / baselineMean
          : candidateMean > 0
            ? Infinity
            : 0,
      maxRatio: options.maxCacheWeightedCostRatio ?? 0.5,
    },
    reason: violations.length > 0 ? violations.join("; ") : decision.reason,
  };
}

/**
 * Cross-model prompt gate. A prompt change counts as a general improvement only when at least
 * minModels distinct models/profiles pass the held-out gate; a promotion on a subset is
 * reported as model-specific and is not approved as general.
 */
export function crossModelPromptGate(profiles, options = {}) {
  const minModels = options.minModels ?? 2;
  const violations = [];
  if (!Array.isArray(profiles) || profiles.length === 0)
    return {
      approved: false,
      general: false,
      violations: ["provide at least 2 model profiles"],
      modelSpecific: [],
      profiles: [],
    };
  const names = profiles.map((profile) => profile?.model);
  if (names.some((name) => typeof name !== "string" || !name.trim()))
    violations.push("each profile needs a model identifier");
  if (new Set(names).size !== names.length) violations.push("duplicate model profile");
  if (profiles.length < minModels)
    violations.push(`need at least ${minModels} distinct model profiles (have ${profiles.length})`);
  const evaluated = profiles.map((profile) => {
    const gate = evolutionGate({
      ...options,
      baselineRows: profile?.baselineRows ?? [],
      candidateRows: profile?.candidateRows ?? [],
    });
    return {
      model: profile?.model ?? "unknown",
      approved: gate.approved,
      promoted: gate.decision?.promoted === true,
      delta: gate.decision?.delta ?? 0,
      pValue: gate.decision?.pValue ?? 1,
      reason: gate.reason,
      cost: gate.cost,
    };
  });
  const promotedModels = evaluated.filter((entry) => entry.approved).map((entry) => entry.model);
  const modelSpecific =
    promotedModels.length > 0 && !evaluated.every((entry) => entry.approved)
      ? evaluated.filter((entry) => !entry.approved).map((entry) => entry.model)
      : [];
  const general = violations.length === 0 && evaluated.every((entry) => entry.approved);
  const approved = general;
  if (violations.length === 0 && !general && modelSpecific.length === 0)
    violations.push("no model profile passed promotion with held-out evidence");
  return {
    approved,
    general,
    modelSpecific,
    violations,
    profiles: evaluated,
    reason: approved
      ? `promoted on ${promotedModels.join(", ")} (${profiles.length} profiles)`
      : violations.length > 0
        ? violations.join("; ")
        : modelSpecific.length > 0
          ? `prompt gain is model-specific (${promotedModels.join(", ")}); not general for ${modelSpecific.join(", ")}`
          : evaluated.map((entry) => `${entry.model}: ${entry.reason}`).join("; "),
  };
}

/**
 * Decomposition stays disabled by default. It may be enabled for an experiment only after a
 * full-cost A/B passes the same held-out gate and its cache-weighted overhead stays bounded.
 */
export function decompositionGate(options = {}) {
  const maxOverhead = options.maxCacheWeightedOverhead ?? 0.5;
  if (!finite(maxOverhead) || maxOverhead < 0)
    return {
      enabled: false,
      defaultEnabled: false,
      reason: "maxCacheWeightedOverhead must be non-negative",
      gate: undefined,
    };
  const gate = evolutionGate(options);
  if (!gate.approved)
    return {
      enabled: false,
      defaultEnabled: false,
      reason: `decomposition stays disabled: ${gate.reason ?? "evidence did not pass"}`,
      gate,
    };
  const overhead = gate.cost.ratio;
  if (!Number.isFinite(overhead) || overhead > maxOverhead)
    return {
      enabled: false,
      defaultEnabled: false,
      reason: `decomposition stays disabled: cache-weighted overhead ${Number.isFinite(overhead) ? Math.round(overhead * 100) : "unbounded"}% exceeds ${Math.round(maxOverhead * 100)}%`,
      gate,
    };
  return {
    enabled: true,
    defaultEnabled: false,
    reason: `explicit opt-in experiment only: held-out promotion passed with ${Math.round(overhead * 100)}% cache-weighted overhead`,
    gate,
  };
}

export { pairedScores };
