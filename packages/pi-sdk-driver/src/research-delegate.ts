import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SessionManager,
  type AgentSession,
  type AgentSessionRuntime,
  type ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import type { SubagentParentContext } from "./subagent-settings.js";

import { phaseAllowedTools } from "./subagent-settings.js";

const RESEARCH_DEADLINE_MS = 8 * 60_000;
const RESEARCH_REPORT_CHARS = 6000;
const RESEARCHER_TOOLS = ["read", "grep", "find", "ls", "project_pointers"];
/** Bound on the deterministic handoff card; the full parent transcript is never copied. */
export const RESEARCH_HANDOFF_CHARS = 2000;
/** Nested delegation is rejected: a researcher must not spawn researchers. */
let researchRunDepth = 0;

export interface ResearchHandoff {
  readonly task: string;
  readonly constraints: readonly string[];
  readonly decisions: readonly string[];
  readonly files: readonly string[];
  readonly entryPoints: readonly string[];
  readonly verification: readonly string[];
  readonly reportFormat: string;
  readonly budgetTokens?: number;
}

/**
 * Deterministic card from the parent state: goal, constraints, decisions, files,
 * verification and the report format. No model call; bounded in size.
 */
export function buildResearchHandoff(input: {
  readonly task: string;
  readonly evidence?: readonly string[];
  readonly reportFormat?: string;
  readonly budgetTokens?: number;
}): string {
  const task = input.task.trim().slice(0, 1000);
  const lines: string[] = [];
  lines.push("## Task");
  lines.push(task || "(no task text)");
  lines.push("## Evidence (paths relative to the workspace)");
  const evidence = (input.evidence ?? [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (evidence.length === 0)
    lines.push("- (none provided; use grep/read to find file:line evidence)");
  else for (const item of evidence) lines.push(`- ${item.slice(0, 200)}`);
  lines.push("## Constraints");
  lines.push("- read-only: no writes, no shell, no nested delegation");
  lines.push("- cite file:line for every claim; say when evidence is missing");
  lines.push("## Report format");
  lines.push((input.reportFormat ?? "short findings list with file:line evidence").slice(0, 300));
  if (input.budgetTokens !== undefined && Number.isFinite(input.budgetTokens)) {
    lines.push(
      `## Budget\n- about ${Math.max(100, Math.floor(input.budgetTokens))} tokens (keep the report short)`,
    );
  }
  const card = lines.join("\n");
  return card.length > RESEARCH_HANDOFF_CHARS
    ? `${card.slice(0, RESEARCH_HANDOFF_CHARS)}\n…[handoff truncated]`
    : card;
}

export interface ResearchDelegateOptions {
  readonly root: string;
  /** Builds a fresh nested runtime; the caller owns session placement (temp dir). */
  readonly createResearcherRuntime: (
    sessionManager: SessionManager,
    parent: SubagentParentContext,
  ) => Promise<AgentSessionRuntime>;
  /** Reserves one parallel-subagent slot; absent lets the researcher run unrestricted. */
  readonly acquireSubagentSlot?: () => (() => void) | undefined;
}

/**
 * delegate_research (future-ideas #9, opt-in): a read-only subagent for
 * untrusted-source or breadth-first reading, with the result returned as
 * evidence. Off unless the workspace's research-delegate flag is on; bounded
 * by a deadline; the nested session lives in a temp dir so the user's chat
 * list stays untouched.
 */
export function researchDelegateExtension(options: ResearchDelegateOptions): ExtensionFactory {
  return (pi) => {
    pi.registerFlag("research-delegate", {
      type: "boolean",
      default: false,
      description: "Enable the read-only delegate_research subagent (local sessions)",
    });
    pi.registerTool({
      name: "delegate_research",
      label: "Research delegate",
      description:
        "Read-only subagent in this workspace (read/grep/ls only; no writes or shell) returns its report. One focused question per call; results are evidence, not conclusions. Requires the research-delegate flag.",
      parameters: {
        type: "object",
        required: ["task"],
        properties: {
          task: {
            type: "string",
            description: "Focused research question",
          },
          evidence: {
            type: "array",
            items: { type: "string" },
            description: "Optional starting paths or file:line references",
          },
          reportFormat: {
            type: "string",
            description: "Optional report shape; defaults to short findings with file:line",
          },
          budgetTokens: {
            type: "number",
            description: "Optional soft token budget for the report",
          },
        },
      },
      async execute(_callId, input, _signal, _onUpdate, ctx) {
        const params = input as {
          task?: string;
          evidence?: unknown;
          reportFormat?: string;
          budgetTokens?: number;
        };
        const task = typeof params.task === "string" ? params.task.trim() : "";
        if (!task || task.length > 2000)
          throw new Error("task must contain 1–2000 characters: one focused research question.");
        if (pi.getFlag("research-delegate") !== true)
          throw new Error(
            "delegate_research is disabled; enable the research-delegate flag for this workspace's next thread.",
          );
        if (researchRunDepth > 0) throw new Error("Nested delegation is not allowed.");
        const parent: SubagentParentContext = {
          ...(ctx?.model?.provider && ctx.model.id
            ? { model: { provider: ctx.model.provider, modelId: ctx.model.id } }
            : {}),
          ...(ctx?.thinkingLevel ? { thinkingLevel: ctx.thinkingLevel } : {}),
        };
        const promptText = `Research task (read-only; report findings with file:line evidence, no changes):\n${buildResearchHandoff(
          {
            task,
            evidence: Array.isArray(params.evidence)
              ? params.evidence.filter((item): item is string => typeof item === "string")
              : [],
            ...(typeof params.reportFormat === "string"
              ? { reportFormat: params.reportFormat }
              : {}),
            ...(typeof params.budgetTokens === "number"
              ? { budgetTokens: params.budgetTokens }
              : {}),
          },
        )}`;
        const report = await runReadOnlySubagent(options, promptText, parent);
        return {
          content: [{ type: "text", text: boundedReport(report) }],
          details: { delegated: true },
        };
      },
    });
  };
}

/**
 * Runs one read-only nested session with the shared slot limiter, temp session dir
 * and deadline. Exported so other opt-in tools (for example review_diff) compose the
 * same runner instead of growing their own copy.
 */
export async function runReadOnlySubagent(
  options: Pick<
    ResearchDelegateOptions,
    "root" | "createResearcherRuntime" | "acquireSubagentSlot"
  >,
  promptText: string,
  parent: SubagentParentContext = {},
  deadlineMs = RESEARCH_DEADLINE_MS,
): Promise<string> {
  const releaseSlot = options.acquireSubagentSlot?.();
  if (options.acquireSubagentSlot && !releaseSlot) {
    throw new Error(
      "Parallel subagent limit reached. Wait for a running subagent to finish or raise the limit in Settings → Subagents.",
    );
  }
  researchRunDepth += 1;
  let scratch: string | undefined;
  let runtime: AgentSessionRuntime | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    scratch = await mkdtemp(join(tmpdir(), "pi-research-"));
    deadline = setTimeout(() => {
      runtime?.session.abort().catch(() => {});
    }, deadlineMs);
    runtime = await options.createResearcherRuntime(
      SessionManager.create(options.root, scratch),
      parent,
    );
    await runtime.session.prompt(promptText, { source: "interactive" });
    return lastAssistantText(runtime.session);
  } finally {
    if (deadline) clearTimeout(deadline);
    researchRunDepth -= 1;
    releaseSlot?.();
    try {
      await runtime?.dispose();
    } catch {
      // A dispose problem must not mask the research result or failure.
    }
    if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Keeps the nested researcher on read-only tools; re-applied each turn so
 * tool_search cannot broaden the set mid-run.
 */
export const researcherToolLimiter: ExtensionFactory = (pi) => {
  // Phase-routed tools: research keeps only read-only inspection tools.
  pi.on("before_agent_start", () =>
    pi.setActiveTools(phaseAllowedTools("research", [...RESEARCHER_TOOLS])),
  );
};

function lastAssistantText(session: AgentSession): string {
  const branch = session.sessionManager.getBranch();
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    if (!entry || entry.type !== "message") continue;
    const message = (entry as { message?: { role?: string; content?: unknown } }).message;
    if (message?.role !== "assistant") continue;
    const parts: Array<{ type?: string; text?: string }> = Array.isArray(message.content)
      ? (message.content as Array<{ type?: string; text?: string }>)
      : [];
    const text = parts
      .map((part) => (part && part.type === "text" ? String(part.text ?? "") : ""))
      .filter(Boolean)
      .join("\n");
    if (text.trim()) return text;
  }
  return "The researcher produced no final text (deadline or empty run). Treat the question as unanswered.";
}

function boundedReport(report: string): string {
  return report.length > RESEARCH_REPORT_CHARS
    ? `${report.slice(0, RESEARCH_REPORT_CHARS)}\n…[report truncated]`
    : report;
}
