/**
 * Deterministic dependency plan for parallel work, bounded by an explicit
 * concurrency limit. No model call: the plan only orders already-declared steps.
 */
export interface DagStep {
  readonly id: string;
  readonly dependsOn: readonly string[];
}

export interface DagIssue {
  readonly kind: "missing-dependency" | "cycle" | "duplicate-id";
  readonly id: string;
  readonly detail: string;
}

export interface DagValidation {
  readonly ok: boolean;
  readonly issues: readonly DagIssue[];
}

export interface DagPlanStep {
  readonly level: number;
  readonly steps: readonly string[];
}

export function validateDag(steps: readonly DagStep[]): DagValidation {
  const issues: DagIssue[] = [];
  const ids = new Set<string>();
  for (const step of steps) {
    if (ids.has(step.id)) {
      issues.push({ kind: "duplicate-id", id: step.id, detail: `duplicate step id ${step.id}` });
      continue;
    }
    ids.add(step.id);
  }
  for (const step of steps) {
    for (const dependency of step.dependsOn) {
      if (!ids.has(dependency)) {
        issues.push({
          kind: "missing-dependency",
          id: step.id,
          detail: `${step.id} depends on unknown step ${dependency}`,
        });
      }
    }
  }
  const visiting = new Set<string>();
  const done = new Set<string>();
  const hasCycle = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (done.has(id)) return false;
    visiting.add(id);
    const step = steps.find((item) => item.id === id);
    for (const dependency of step?.dependsOn ?? []) {
      if (!ids.has(dependency)) continue;
      if (hasCycle(dependency)) return true;
    }
    visiting.delete(id);
    done.add(id);
    return false;
  };
  for (const step of steps) {
    if (hasCycle(step.id)) {
      issues.push({ kind: "cycle", id: step.id, detail: `dependency cycle reaches ${step.id}` });
      break;
    }
  }
  return { ok: issues.length === 0, issues };
}

/**
 * Level-by-level order of steps. Returns an empty plan when the graph is
 * invalid: a partially applicable plan is never produced for a broken graph.
 */
export function planDag(steps: readonly DagStep[], maxParallel: number): readonly DagPlanStep[] {
  if (!validateDag(steps).ok) return [];
  const limit = Number.isFinite(maxParallel) ? Math.max(1, Math.floor(maxParallel)) : 1;
  const levels: string[][] = [];
  const depth = new Map<string, number>();
  const depthOf = (id: string, seen: Set<string>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    const step = steps.find((item) => item.id === id);
    let value = 0;
    if (step && step.dependsOn.length > 0) {
      let max = 0;
      for (const dependency of step.dependsOn) {
        if (seen.has(dependency)) continue;
        seen.add(dependency);
        max = Math.max(max, depthOf(dependency, seen) + 1);
        seen.delete(dependency);
      }
      value = max;
    }
    depth.set(id, value);
    return value;
  };
  for (const step of steps) {
    const level = depthOf(step.id, new Set());
    const bucket = levels[level] ?? (levels[level] = []);
    bucket.push(step.id);
  }
  const plan: DagPlanStep[] = [];
  for (let level = 0; level < levels.length; level += 1) {
    const ids = (levels[level] ?? []).slice().sort();
    for (let start = 0; start < ids.length; start += limit) {
      plan.push({ level, steps: ids.slice(start, start + limit) });
    }
  }
  return plan;
}
