/**
 * Deterministic orchestration plan (desktop side): a DAG of child threads with
 * explicit dependencies, bounded by the parallel slot limit. Pure module: no
 * runtime imports, so Electron code and unit tests share one implementation.
 */
export interface OrchestrationPlanStep {
  readonly id: string;
  readonly goal: string;
  readonly dependsOn: readonly string[];
}

export interface OrchestrationPlan {
  readonly ok: boolean;
  readonly issues: readonly string[];
  readonly levels: readonly (readonly string[])[];
}

export function planOrchestration(
  levelCount: number,
  steps: readonly OrchestrationPlanStep[],
): OrchestrationPlan {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const step of steps) {
    if (!step.id.trim()) issues.push("step id is required");
    if (ids.has(step.id)) issues.push(`duplicate step id: ${step.id}`);
    if (!step.goal.trim()) issues.push(`step ${step.id} has no goal`);
    ids.add(step.id);
  }
  for (const step of steps) {
    for (const dep of step.dependsOn) {
      if (!ids.has(dep)) issues.push(`unknown dependency: ${dep} in ${step.id}`);
      if (dep === step.id) issues.push(`cycle detected: ${step.id} depends on itself`);
    }
  }
  const levels: string[][] = [];
  const placed = new Set<string>();
  let guard = steps.length + 1;
  while (placed.size < steps.length && guard-- > 0) {
    const layer = steps
      .filter((step) => !placed.has(step.id))
      .filter((step) => step.dependsOn.every((dep) => placed.has(dep)))
      .map((step) => step.id)
      .slice(0, Math.max(1, Math.floor(levelCount)));
    if (layer.length === 0) {
      if (!issues.some((issue) => issue.includes("cycle")))
        issues.push("cycle detected in the plan dependencies");
      break;
    }
    for (const id of layer) placed.add(id);
    levels.push(layer);
  }
  return { ok: issues.length === 0, issues, levels: issues.length === 0 ? levels : [] };
}
