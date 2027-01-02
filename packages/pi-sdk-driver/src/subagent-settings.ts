import type { SubagentSettings } from "@pi-gui/session-driver";

export interface SubagentParentContext {
  readonly model?: { readonly provider: string; readonly modelId: string };
  readonly thinkingLevel?: string;
}

export interface ResolvedSubagentOptions {
  readonly model?: { readonly provider: string; readonly modelId: string };
  readonly thinkingLevel?: string;
}

/**
 * Resolves configured subagent model and effort against the parent session.
 * `default` keeps Pi's default model/thinking; `inherit` copies the parent;
 * `model` and explicit effort levels apply as configured.
 */
export function resolveSubagentTarget(
  settings: SubagentSettings,
  parent: SubagentParentContext = {},
): ResolvedSubagentOptions {
  let model: { readonly provider: string; readonly modelId: string } | undefined;
  if (settings.modelMode === "inherit") {
    model = parent.model;
  } else if (settings.modelMode === "model") {
    const provider = settings.provider?.trim();
    const modelId = settings.modelId?.trim();
    if (provider && modelId) model = { provider, modelId };
  }
  let thinkingLevel: string | undefined;
  if (settings.effort === "inherit") thinkingLevel = parent.thinkingLevel;
  else if (settings.effort !== "default") thinkingLevel = settings.effort;
  return {
    ...(model ? { model } : {}),
    ...(thinkingLevel ? { thinkingLevel } : {}),
  };
}

export function clampSubagentMaxParallel(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(8, Math.max(1, Math.floor(value)));
}

/**
 * Role/phase context pack: bounded, deterministic, no LLM call. Parent keeps
 * the goal and constraints; a child gets only what its phase needs.
 */
export type SubagentPhase = "research" | "child-thread" | "verification";

export interface ContextPackInput {
  readonly phase: SubagentPhase;
  readonly goal: string;
  readonly constraints?: readonly string[];
  readonly decisions?: readonly string[];
  readonly changedFiles?: readonly string[];
  readonly entryPoints?: readonly string[];
  readonly verificationCommand?: string;
  readonly reportFormat?: string;
  readonly budgetTokens?: number;
}

const CONTEXT_PACK_CHARS = 2400;
const PHASE_RULES: Record<SubagentPhase, readonly string[]> = {
  research: ["read-only: no edits, no shell, no nested delegation", "cite file:line evidence"],
  "child-thread": ["may edit only inside the workspace", "return a short report and changed files"],
  verification: [
    "run the declared check only",
    "report command, exit code and the verifier Check ID",
  ],
};

export function buildContextPack(input: ContextPackInput): string {
  const lines: string[] = [];
  lines.push(`## Phase: ${input.phase}`);
  lines.push("## Goal");
  lines.push(input.goal.trim().slice(0, 600) || "(no goal provided)");
  const rules = PHASE_RULES[input.phase];
  lines.push("## Rules");
  for (const rule of rules) lines.push(`- ${rule}`);
  const constraints = (input.constraints ?? []).slice(0, 6);
  if (constraints.length > 0) {
    lines.push("## Constraints");
    for (const item of constraints) lines.push(`- ${item.slice(0, 200)}`);
  }
  const decisions = (input.decisions ?? []).slice(0, 6);
  if (decisions.length > 0) {
    lines.push("## Decisions");
    for (const item of decisions) lines.push(`- ${item.slice(0, 200)}`);
  }
  const files = (input.changedFiles ?? []).slice(0, 12);
  if (files.length > 0) {
    lines.push("## Changed files");
    for (const file of files) lines.push(`- ${file.slice(0, 200)}`);
  }
  const entryPoints = (input.entryPoints ?? []).slice(0, 6);
  if (entryPoints.length > 0) {
    lines.push("## Entry points");
    for (const item of entryPoints) lines.push(`- ${item.slice(0, 160)}`);
  }
  if (input.verificationCommand) {
    lines.push("## Verification");
    lines.push(`- ${input.verificationCommand.slice(0, 200)}`);
  }
  lines.push("## Report format");
  lines.push(
    (input.reportFormat ?? "short report with file:line evidence and changed files").slice(0, 200),
  );
  if (input.budgetTokens !== undefined && Number.isFinite(input.budgetTokens)) {
    lines.push(`## Budget\n- about ${Math.max(100, Math.floor(input.budgetTokens))} tokens`);
  }
  const pack = lines.join("\n");
  return pack.length > CONTEXT_PACK_CHARS
    ? `${pack.slice(0, CONTEXT_PACK_CHARS)}\n…[context pack truncated]`
    : pack;
}

/** Tools a phase may use (order matches pi's stable prompt surface). */
export function phaseAllowedTools(phase: SubagentPhase, available: readonly string[]): string[] {
  const allowed = new Set(available);
  if (phase === "research")
    return available.filter((tool) =>
      ["read", "grep", "find", "ls", "project_pointers"].includes(tool),
    );
  if (phase === "verification")
    return available.filter(
      (tool) =>
        tool === "project_verify" ||
        (allowed.has(tool) && ["read", "grep", "find", "ls"].includes(tool)),
    );
  return [...available].filter((tool) => tool !== "delegate_research");
}

/** Deterministic subagent routing: phase → model/effort target and allowed tools. */
export interface SubagentRoute {
  readonly phase: SubagentPhase;
  readonly thinkingLevel?: string;
  readonly allowedTools: readonly string[];
}

export function routeSubagent(
  phase: SubagentPhase,
  availableTools: readonly string[],
  parentThinkingLevel?: string,
): SubagentRoute {
  return {
    phase,
    ...(phase === "verification" ? { thinkingLevel: parentThinkingLevel ?? "low" } : {}),
    allowedTools: phaseAllowedTools(phase, availableTools),
  };
}

/**
 * Applies the configured subagent target to a phase route. Verification runs
 * with a low-effort default; research and child threads inherit the parent's
 * thinking level unless the settings fix one explicitly.
 */
export function routeSubagentTarget(
  settings: SubagentSettings,
  parent: SubagentParentContext,
  phase: SubagentPhase,
  availableTools: readonly string[],
): ResolvedSubagentOptions & SubagentRoute {
  const target = resolveSubagentTarget(settings, parent);
  const routed = routeSubagent(phase, availableTools, parent.thinkingLevel);
  return {
    ...target,
    ...(target.thinkingLevel === undefined && routed.thinkingLevel !== undefined
      ? { thinkingLevel: routed.thinkingLevel }
      : {}),
    phase,
    allowedTools: routed.allowedTools,
  };
}
