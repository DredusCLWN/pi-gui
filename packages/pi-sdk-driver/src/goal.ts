import type { ExtensionContext, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { updateTaskReadiness } from "./task-readiness.js";
import { randomUUID, createHash } from "node:crypto";
import { toolConfirmedSourceChange } from "./tool-result-freshness.js";
import { isVerificationCommand } from "./verification-ledger.js";

const ENTRY = "pi-gui.goal.v1";
const READINESS_ENTRY = "pi-gui.readiness.v1";
/** Consecutive finished turns without a change or a check: a re-read file and the same
 * report again are not progress. */
const NO_PROGRESS_LIMIT = 3;
/** Three identical tool-free final replies in a row mean the goal is looping. */
const REPEATED_REPLY_LIMIT = 3;
/** Finished turns one goal may be continued on its own; /goal resume starts a fresh count. */
const MAX_CONTINUATIONS = 10;
const MAX_GOAL_TIME_MINUTES = 24 * 60;
const TIMER_ROW = "Timer remaining";
const GOAL_TIME_UP_CUSTOM_TYPE = "pi-gui.goal-time-up";
const GOAL_BUDGET_UP_CUSTOM_TYPE = "pi-gui.goal-budget-up";
const GOAL_BUDGET_UP_MESSAGE =
  "One wrap-up turn: stop starting new steps or tools. Summarize what is done, what remains, and any blockers for the user. Do not call goal_status complete without verified evidence.";
const GOAL_TIME_UP_MESSAGE =
  "Time is up. Stop working now: do not start new steps or tools. Summarize what is done, what remains, and any blockers for the user.";
type PauseKind = "user" | "interrupted" | "reopened" | "timeout" | "budget";

/** Parse `/goal tokens:<n>`: a positive integer token budget. */
function parseTokenBudget(token: string): number | undefined {
  const match = /^tokens:(\d+)$/i.exec(token);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

/** Parse `/goal deadline:<ISO time | +<n>m | +<n>h>` into an absolute epoch deadline. */
function parseDeadline(
  token: string,
  now: number,
): { deadlineAt?: number; error?: string } | undefined {
  const match = /^deadline:(.+)$/i.exec(token);
  if (!match) return undefined;
  const raw = match[1]!.trim();
  const relative = /^\+(\d+)([mh])$/i.exec(raw);
  if (relative) {
    const amount = Number(relative[1]);
    const ms = relative[2]!.toLowerCase() === "h" ? amount * 3_600_000 : amount * 60_000;
    if (!Number.isFinite(amount) || amount <= 0 || ms > MAX_GOAL_TIME_MINUTES * 60_000)
      return {
        error:
          "Use deadline:+<n>m or deadline:+<n>h (up to 24h), for example /goal deadline:+30m <task>.",
      };
    return { deadlineAt: now + ms };
  }
  const absolute = Date.parse(raw);
  if (!Number.isFinite(absolute))
    return {
      error:
        "Use deadline:<ISO time>, deadline:+<n>m or deadline:+<n>h, for example /goal deadline:+30m <task>.",
    };
  if (absolute <= now) return { error: "The goal deadline must be in the future." };
  if (absolute - now > MAX_GOAL_TIME_MINUTES * 60_000)
    return { error: "Use a goal deadline within 24 hours." };
  return { deadlineAt: absolute };
}
const VERIFY_CHECKS = ["build", "test", "typecheck", "lint"] as const;
type GoalVerifyCheck = (typeof VERIFY_CHECKS)[number];
/** Outcome of a harness-run verification; supplied by the runtime, faked in tests. */
export interface GoalVerifierResult {
  readonly success: boolean;
  readonly command: string;
  readonly output: string;
  readonly fromCache?: boolean;
  /** The check could not start at all (manifest, approval, sandbox): do not loop. */
  readonly setupError?: string;
}
export interface GoalVerifier {
  (check: GoalVerifyCheck, signal?: AbortSignal): Promise<GoalVerifierResult>;
}
interface Goal {
  id: string;
  version: 1;
  objective: string;
  status: "active" | "paused" | "blocked" | "complete";
  reason?: string;
  pauseKind?: PauseKind;
  waitingForAnswer?: boolean;
  timeLimitMs?: number;
  timeRemainingMs?: number;
  timerFinalTurn?: boolean;
  /** Optional harness-run verifier bound to the goal; complete requires its pass. */
  verifyCheck?: GoalVerifyCheck;
  verifyPassedAt?: string;
  /** Optional token budget and usage counters reported by Pi for this goal. */
  tokenBudget?: number;
  tokensUsed?: number;
  tokensFromCache?: number;
  /** Absolute wall-clock deadline (epoch ms), separate from the active timer. */
  deadlineAt?: number;
  /** Set once the single wrap-up turn has been requested. */
  budgetFinalTurn?: boolean;
}
const PAUSE_KINDS = ["user", "interrupted", "reopened", "timeout"] as const;

type ParsedGoalTime = { readonly budgetMs: number } | { readonly error: string };

/** Parse a leading numeric `/goal` token as HH.MM; `0.5` means 50 minutes, `0.05` means 5. */
function parseGoalTimeToken(token: string): ParsedGoalTime | undefined {
  if (!/^\d+(?:\.\d+)?$/.test(token)) return undefined;
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(token);
  if (!match) {
    return {
      error: "Use the time format HH.MM from 0.01 to 24.00, for example /goal 24 <task>.",
    };
  }
  const hours = Number(match[1] ?? 0);
  const minutes = match[2] === undefined ? 0 : Number(match[2].padEnd(2, "0"));
  const totalMinutes = hours * 60 + minutes;
  if (minutes >= 60 || totalMinutes < 1 || totalMinutes > MAX_GOAL_TIME_MINUTES) {
    return {
      error:
        "Use a goal time from 0.01 to 24.00 in HH.MM format (minutes 00–59, minimum 1 minute), for example /goal 0.5 <task>.",
    };
  }
  return { budgetMs: totalMinutes * 60_000 };
}
const INTERRUPTED_PAUSE = /^Run (?:interrupted|stopped or failed)/i;
function isInterruptedPause(goal: Goal): boolean {
  return (
    goal.status === "paused" &&
    (goal.pauseKind === "interrupted" ||
      (goal.pauseKind === undefined && INTERRUPTED_PAUSE.test(goal.reason ?? "")))
  );
}
function currentGoal(ctx: ExtensionContext): Goal | undefined {
  for (const entry of [...ctx.sessionManager.getBranch()].reverse()) {
    if (entry.type !== "custom" || entry.customType !== ENTRY) continue;
    const data = entry.data as Partial<Goal> | undefined;
    if (
      data?.version === 1 &&
      typeof data.id === "string" &&
      typeof data.objective === "string" &&
      (data.status === "active" ||
        data.status === "paused" ||
        data.status === "blocked" ||
        data.status === "complete")
    ) {
      const timeLimitMs =
        typeof data.timeLimitMs === "number" &&
        Number.isFinite(data.timeLimitMs) &&
        data.timeLimitMs > 0
          ? Math.min(data.timeLimitMs, MAX_GOAL_TIME_MINUTES * 60_000)
          : undefined;
      const timeRemainingMs =
        timeLimitMs === undefined
          ? undefined
          : typeof data.timeRemainingMs === "number" && Number.isFinite(data.timeRemainingMs)
            ? Math.min(Math.max(0, data.timeRemainingMs), timeLimitMs)
            : timeLimitMs;
      return {
        version: 1,
        id: data.id,
        objective: data.objective.slice(0, 8000),
        status: data.status,
        ...(typeof data.reason === "string" ? { reason: data.reason.slice(0, 600) } : {}),
        ...(typeof data.pauseKind === "string" &&
        (PAUSE_KINDS as readonly string[]).includes(data.pauseKind)
          ? { pauseKind: data.pauseKind as PauseKind }
          : {}),
        ...(data.waitingForAnswer === true ? { waitingForAnswer: true } : {}),
        ...(timeLimitMs !== undefined && timeRemainingMs !== undefined
          ? { timeLimitMs, timeRemainingMs }
          : {}),
        ...(data.timerFinalTurn === true ? { timerFinalTurn: true } : {}),
        ...(typeof data.verifyCheck === "string" &&
        (VERIFY_CHECKS as readonly string[]).includes(data.verifyCheck)
          ? { verifyCheck: data.verifyCheck as GoalVerifyCheck }
          : {}),
        ...(typeof data.verifyPassedAt === "string" ? { verifyPassedAt: data.verifyPassedAt } : {}),
        ...(typeof data.tokenBudget === "number" &&
        Number.isFinite(data.tokenBudget) &&
        data.tokenBudget > 0
          ? { tokenBudget: Math.min(Math.floor(data.tokenBudget), 1_000_000_000) }
          : {}),
        ...(typeof data.tokensUsed === "number" &&
        Number.isFinite(data.tokensUsed) &&
        data.tokensUsed >= 0
          ? { tokensUsed: Math.floor(data.tokensUsed) }
          : {}),
        ...(typeof data.tokensFromCache === "number" &&
        Number.isFinite(data.tokensFromCache) &&
        data.tokensFromCache >= 0
          ? { tokensFromCache: Math.floor(data.tokensFromCache) }
          : {}),
        ...(typeof data.deadlineAt === "number" &&
        Number.isFinite(data.deadlineAt) &&
        data.deadlineAt > 0
          ? { deadlineAt: Math.floor(data.deadlineAt) }
          : {}),
        ...(data.budgetFinalTurn === true ? { budgetFinalTurn: true } : {}),
      };
    }
  }
  return undefined;
}

/** Verifier evidence shown to the next continuation turn; bounded like other tool output. */
function verifierEvidence(result: GoalVerifierResult, check: GoalVerifyCheck): string {
  const tail = result.output.length > 3000 ? result.output.slice(-3000) : result.output;
  return [
    `Goal verifier ran ${result.command || check} (${result.fromCache ? "cached pass" : "fresh run"}): FAILED${result.setupError ? ` to start: ${result.setupError}` : ""}`,
    tail.trim() ? `Verifier evidence (tail):\n${tail.trim()}` : "Verifier produced no output.",
  ].join("\n");
}

/** Work that can move a goal forward: a change to the workspace, or a check of it. */
function isProgress(event: {
  toolName: string;
  isError: boolean;
  input?: unknown;
  details?: unknown;
}): boolean {
  if (event.isError) return false;
  if (["edit", "write", "apply_patch", "project_verify"].includes(event.toolName)) return true;
  if (event.toolName === "bash" || event.toolName === "powershell") {
    const command = (event.input as { command?: unknown } | undefined)?.command;
    const checked = typeof command === "string" && isVerificationCommand(command);
    return checked || toolConfirmedSourceChange(event.details);
  }
  return toolConfirmedSourceChange(event.details);
}

/**
 * Deterministic signature of a tool-free assistant reply: whitespace-collapsed text.
 * Returns undefined when the message made tool calls, is empty, or is not a final
 * stop. Short valid replies (even a one-word answer) still produce a signature, so
 * the check never depends on a token-count threshold.
 */
function assistantReplySignature(message: Record<string, unknown>): string | undefined {
  if (message.role !== "assistant") return undefined;
  const stopReason = message.stopReason;
  if (stopReason !== undefined && stopReason !== "stop") return undefined;
  const content = Array.isArray(message.content) ? message.content : [];
  const parts: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const record = part as { type?: unknown; text?: unknown };
    if (record.type === "toolCall" || record.type === "tool_call") return undefined;
    if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
  }
  const text = parts.join("\n").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** Goal state lives in native Pi entries; only an explicit goal enables continuations. */
export function createGoalExtension(
  options: { readonly verify?: GoalVerifier } = {},
): ExtensionFactory {
  return (pi) => {
    let noProgress = 0;
    let continuations = 0;
    let lastReplySignature: string | undefined;
    let repeatedReplies = 0;
    let addedChecklist = false;
    let timerSegment: { goalId: string; startedAt: number } | undefined;
    let inRun = false;
    let deferredDeactivation = false;
    const removeGoalTools = () => {
      const tools = pi.getActiveTools();
      const next = tools.filter(
        (name) => name !== "goal_status" && !(addedChecklist && name === "task_checklist"),
      );
      if (next.length !== tools.length) pi.setActiveTools(next);
      addedChecklist = false;
    };
    const configureTools = (active: boolean) => {
      if (!active) {
        // The model can finish a goal and keep calling tools in the same run. Removing schemas
        // mid-run rewrites the cached prompt prefix before the model has stopped, so drop them
        // when the run ends instead.
        if (inRun) deferredDeactivation = true;
        else removeGoalTools();
        return;
      }
      deferredDeactivation = false;
      const tools = pi.getActiveTools();
      addedChecklist ||= !tools.includes("task_checklist");
      const next = [...new Set([...tools, "goal_status", "task_checklist"])];
      if (next.length !== tools.length || next.some((name, index) => name !== tools[index]))
        pi.setActiveTools(next);
    };
    const timerRemaining = (goal: Goal): number | undefined => {
      if (goal.timeLimitMs === undefined) return undefined;
      const base = goal.timeRemainingMs ?? goal.timeLimitMs;
      if (!timerSegment || timerSegment.goalId !== goal.id) return Math.max(0, base);
      return Math.max(0, base - Math.max(0, Date.now() - timerSegment.startedAt));
    };
    const settleTimer = (goal: Goal): Goal => {
      if (goal.timeLimitMs === undefined) return goal;
      const remainingMs = timerRemaining(goal) ?? goal.timeLimitMs;
      if (goal.status === "active") {
        timerSegment = { goalId: goal.id, startedAt: Date.now() };
      } else if (timerSegment?.goalId === goal.id) {
        timerSegment = undefined;
      }
      return { ...goal, timeRemainingMs: remainingMs };
    };
    const save = (input: Goal) => {
      const goal = settleTimer(input);
      configureTools(goal.status === "active");
      pi.appendEntry(ENTRY, goal);
      pi.appendEntry("pi-gui.card", {
        key: "pi-gui.goal",
        title: "Goal",
        subtitle: goal.status,
        tone:
          goal.status === "complete"
            ? "success"
            : goal.status === "blocked"
              ? "warning"
              : "neutral",
        rows: [
          { label: "Objective", value: goal.objective },
          ...(goal.reason ? [{ label: "Reason", value: goal.reason }] : []),
          ...(goal.deadlineAt !== undefined
            ? [{ label: "Deadline", value: new Date(goal.deadlineAt).toISOString() }]
            : []),
          ...(goal.tokenBudget !== undefined
            ? [{ label: "Tokens used", value: `${goal.tokensUsed ?? 0} / ${goal.tokenBudget}` }]
            : []),
          ...(goal.timeLimitMs !== undefined
            ? [
                {
                  label: TIMER_ROW,
                  value: String(Math.max(0, goal.timeRemainingMs ?? goal.timeLimitMs)),
                },
              ]
            : []),
        ],
      });
    };
    pi.registerCommand("goal", {
      description:
        "Work toward a verified goal. /goal <task>, /goal <HH.MM> <task>, resume, pause, complete, or status",
      async handler(args, ctx) {
        const input = args.trim();
        if (input.length > 8000) {
          ctx.ui.notify(
            "Goal is too long (maximum 8000 characters). Shorten it without losing requirements.",
            "error",
          );
          return;
        }
        const prior = currentGoal(ctx);
        if (!input || input === "status") {
          if (prior) save(prior);
          else ctx.ui.notify("Use /goal <task> to start a goal.", "info");
          return;
        }
        if (input === "pause" || input === "stop") {
          if (prior)
            save({ ...prior, status: "paused", reason: "Paused by user", pauseKind: "user" });
          ctx.abort();
          return;
        }
        if (input === "complete") {
          if (!prior || prior.status === "complete") {
            ctx.ui.notify("There is no unfinished goal to complete.", "info");
            return;
          }
          save({
            version: 1,
            id: prior.id,
            objective: prior.objective,
            status: "complete",
            reason: "Completed by user",
          });
          ctx.abort();
          return;
        }
        if (input === "resume" && (!prior || prior.status === "complete")) {
          ctx.ui.notify("There is no unfinished goal to resume.", "info");
          return;
        }
        if (
          input === "resume" &&
          prior?.timeLimitMs !== undefined &&
          (prior.timeRemainingMs ?? 0) <= 0
        ) {
          ctx.ui.notify(
            "Goal time limit is exhausted. Start a new /goal <hours> <task> to set a new timer.",
            "info",
          );
          return;
        }
        let objective: string;
        let timer: { timeLimitMs: number; timeRemainingMs: number } | undefined;
        let verifyCheck: GoalVerifyCheck | undefined;
        let tokenBudget: number | undefined;
        let deadlineAt: number | undefined;
        if (input === "resume") {
          objective = prior!.objective;
          if (prior!.timeLimitMs !== undefined) {
            timer = {
              timeLimitMs: prior!.timeLimitMs,
              timeRemainingMs: prior!.timeRemainingMs ?? prior!.timeLimitMs,
            };
          }
          verifyCheck = prior!.verifyCheck;
          tokenBudget = prior!.tokenBudget;
          deadlineAt = prior!.deadlineAt;
        } else {
          let working = input;
          // Optional initial time token.
          const space = working.search(/\s/);
          const first = space === -1 ? working : working.slice(0, space);
          const parsed = parseGoalTimeToken(first);
          if (parsed && "error" in parsed) {
            ctx.ui.notify(parsed.error, "error");
            return;
          }
          if (parsed) {
            working = space === -1 ? "" : working.slice(space + 1).trim();
            if (!working) {
              ctx.ui.notify("Add a task after the hours, for example /goal 24 <task>.", "error");
              return;
            }
            timer = { timeLimitMs: parsed.budgetMs, timeRemainingMs: parsed.budgetMs };
          }
          // Optional `verify:<check>` token binds a harness-run verification to the goal.
          const verifyMatch = /(?:^|\s)verify:([a-z]+)(?=\s|$)/i.exec(working);
          if (verifyMatch) {
            const requested = verifyMatch[1]!.toLowerCase();
            if (!(VERIFY_CHECKS as readonly string[]).includes(requested)) {
              ctx.ui.notify(
                `Unknown verifier check "${requested}". Use verify:${VERIFY_CHECKS.join("|")}.`,
                "error",
              );
              return;
            }
            verifyCheck = requested as GoalVerifyCheck;
            working = working.replace(verifyMatch[0], " ").trim();
          }
          // Optional token budget and absolute deadline, independent of the timer.
          const budgetMatch = /(?:^|\s)tokens:(\d+)(?=\s|$)/i.exec(working);
          if (budgetMatch) {
            tokenBudget = parseTokenBudget(budgetMatch[0].trim());
            working = working.replace(budgetMatch[0], " ").trim();
            if (tokenBudget === undefined) {
              ctx.ui.notify(
                "Use tokens:<positive integer>, for example /goal tokens:50000 <task>.",
                "error",
              );
              return;
            }
          }
          const deadlineMatch = /(?:^|\s)deadline:(\S+)/i.exec(working);
          if (deadlineMatch) {
            const parsedDeadline = parseDeadline(deadlineMatch[0].trim(), Date.now());
            working = working.replace(deadlineMatch[0], " ").trim();
            if (
              !parsedDeadline ||
              parsedDeadline.error ||
              parsedDeadline.deadlineAt === undefined
            ) {
              ctx.ui.notify(
                parsedDeadline?.error ??
                  "Use deadline:<ISO time> or deadline:+<n>m, for example /goal deadline:+30m <task>.",
                "error",
              );
              return;
            }
            deadlineAt = parsedDeadline.deadlineAt;
          }
          if (!working) {
            ctx.ui.notify(
              "Add a task after verify:<check>, for example /goal verify:test <task>.",
              "error",
            );
            return;
          }
          objective = working;
        }
        noProgress = 0;
        continuations = 0;
        lastReplySignature = undefined;
        repeatedReplies = 0;
        save({
          version: 1,
          id: input === "resume" ? prior!.id : randomUUID(),
          objective,
          status: "active",
          ...(timer ? timer : {}),
          ...(verifyCheck ? { verifyCheck } : {}),
          ...(tokenBudget !== undefined ? { tokenBudget, tokensUsed: 0, tokensFromCache: 0 } : {}),
          ...(deadlineAt !== undefined ? { deadlineAt } : {}),
        });
        pi.sendUserMessage(
          `Goal: ${objective}\nContinue until the requested result is verified. Record all acceptance criteria with task_checklist; use goal_status to complete or report a concrete external blocker. Preserve the user's restrictions.${
            timer
              ? " A timer is active: keep working and making concrete improvements until it reaches 00:00; do not call goal_status complete while time remains."
              : ""
          }${
            verifyCheck
              ? ` The harness verifier will run \`verify:${verifyCheck}\` on the natural stop point; goal_status complete requires its pass.`
              : ""
          }${
            tokenBudget !== undefined
              ? ` A token budget of ${tokenBudget} is active; when it runs out you get one wrap-up turn, never an automatic completion.`
              : ""
          }${
            deadlineAt !== undefined
              ? " A wall-clock deadline is active; when it passes you get one wrap-up turn, never an automatic completion."
              : ""
          }`,
          { deliverAs: "followUp" },
        );
      },
    });
    pi.registerTool({
      name: "goal_status",
      label: "Goal status",
      description:
        "Update an explicitly started /goal. Complete only after task_checklist covers the whole goal with fresh evidence; a timed goal stays active until its timer reaches 00:00. blocked requires a concrete external dependency or decision. Progress does not itself prove completion.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["progress", "complete", "blocked"] },
          reason: {
            type: "string",
            maxLength: 600,
            description:
              "At most 600 characters; summarize the outcome and put the detailed report in the final answer.",
          },
        },
        required: ["action"],
      },
      async execute(_id, args, _signal, _update, ctx) {
        const goal = currentGoal(ctx);
        const params: Record<string, unknown> = args;
        const failure = (text: string) => ({
          details: {},
          isError: true,
          content: [{ type: "text" as const, text }],
        });
        const action = params.action;
        const reason = typeof params.reason === "string" ? params.reason : undefined;
        if (typeof action !== "string" || !["progress", "complete", "blocked"].includes(action))
          return failure("Invalid goal action.");
        if (!goal || goal.status !== "active")
          return failure("No active goal. Only the user can start or resume it with /goal.");
        if (action === "complete") {
          if (goal.timeLimitMs !== undefined && (timerRemaining(goal) ?? 0) > 0)
            return failure(
              "The goal timer is still running. Keep working on concrete improvements until it reaches 00:00; do not call goal_status complete while time remains.",
            );
          if (goal.verifyCheck && !goal.verifyPassedAt) {
            // Complete requires a passing harness-run verifier bound to the goal.
            const verifier = options.verify;
            if (!verifier)
              return failure(
                `Goal verifier (${goal.verifyCheck}) is not available here: the check cannot be started. Report a concrete external blocker with goal_status blocked.`,
              );
            let outcome: GoalVerifierResult;
            try {
              outcome = await verifier(goal.verifyCheck);
            } catch (error) {
              outcome = {
                success: false,
                command: "",
                output: "",
                setupError: error instanceof Error ? error.message : String(error),
              };
            }
            if (outcome.setupError)
              return failure(
                `Goal verifier could not start (${goal.verifyCheck}): ${outcome.setupError} Report a concrete external blocker with goal_status blocked.`,
              );
            if (!outcome.success)
              return failure(
                `Goal verifier failed: goal_status complete requires the passing check.\n${verifierEvidence(outcome, goal.verifyCheck)}`,
              );
            save({ ...goal, verifyPassedAt: new Date().toISOString() });
          }
          try {
            const branch = ctx.sessionManager.getBranch();
            const start = branch.findIndex(
              (entry) =>
                entry.type === "custom" &&
                entry.customType === ENTRY &&
                (entry.data as Partial<Goal> | undefined)?.id === goal.id,
            );
            const readiness = updateTaskReadiness(branch, { resume: true });
            // The readiness snapshot can carry the taskId of an earlier request when
            // resume keeps the criteria through a new user/goal turn. What proves the
            // goal is that the snapshot itself was recorded after the goal started.
            const readinessIndex = branch.reduce(
              (found, entry, index) =>
                entry.type === "custom" && entry.customType === READINESS_ENTRY ? index : found,
              -1,
            );
            if (start < 0 || readinessIndex <= start)
              return failure(
                "These criteria belong to an earlier task. Record acceptance criteria for this goal first.",
              );
            if (
              !readiness.criteria.length ||
              readiness.criteria.some(
                (row) => row.status !== "verified" && row.status !== "not_applicable",
              )
            ) {
              if (!readiness.criteria.length)
                return failure(
                  "Goal is not verified: record acceptance criteria and fresh check evidence with task_checklist first.",
                );
              const incomplete = readiness.criteria.filter(
                (row) => row.status !== "verified" && row.status !== "not_applicable",
              );
              const blocked = incomplete
                .filter((row) => row.status === "blocked")
                .map((row) => row.id);
              const pending = incomplete
                .filter((row) => row.status === "pending")
                .map((row) => row.id);
              return failure(
                `Goal is not verified: every criterion must be verified or not_applicable.${
                  blocked.length
                    ? ` Blocked criteria cannot close a goal (${blocked.join(", ")}): mark a criterion that no command can prove not_applicable with a reason, remove it with a reason, or call goal_status blocked with the concrete decision needed.`
                    : ""
                }${
                  pending.length
                    ? ` Pending criteria: ${pending.join(", ")} — after a successful standalone check, mark them verified with evidence "latest" (or the exact call ID), or update the checklist.`
                    : ""
                }`,
              );
            }
            const changed = branch
              .slice(start + 1)
              .some(
                (entry) =>
                  entry.type === "message" &&
                  entry.message.role === "toolResult" &&
                  !entry.message.isError &&
                  (["edit", "write", "apply_patch"].includes(entry.message.toolName) ||
                    toolConfirmedSourceChange(entry.message.details)),
              );
            if (changed && !readiness.criteria.some((row) => row.status === "verified"))
              return failure(
                "Files changed during this goal. At least one successful applicable verification is required; all criteria cannot be not_applicable.",
              );
          } catch {
            return failure("Goal is not verified: record task_checklist and check evidence first.");
          }
          save({ ...goal, status: "complete", ...(reason ? { reason: reason } : {}) });
        } else if (action === "blocked") {
          if (!reason?.trim())
            return failure("Name the concrete blocker and required user decision.");
          save({ ...goal, status: "blocked", reason: reason.trim() });
        } else {
          save({ ...goal, ...(reason ? { reason: reason } : {}) });
        }
        return {
          details: {},
          content: [
            {
              type: "text" as const,
              text:
                action === "progress"
                  ? "Progress recorded. Continue the goal."
                  : `Goal ${action}. Give the user a factual final report.`,
            },
          ],
        };
      },
    });
    pi.on("session_start", (_event, ctx) => {
      timerSegment = undefined;
      const goal = currentGoal(ctx);
      // A blocked goal is already waiting on a concrete user decision. Keep that
      // status (and its reason) instead of rewriting it to paused on reopen; a
      // question-blocked goal still needs the normal resume path.
      if (
        goal &&
        (goal.status === "active" || (goal.status === "blocked" && goal.waitingForAnswer === true))
      )
        save({
          ...goal,
          status: "paused",
          pauseKind: "reopened",
          reason: `Session reopened; use /goal resume. ${goal.reason ?? ""}`.slice(0, 600),
        });
    });
    pi.on("message_end", (event, ctx) => {
      const goal = currentGoal(ctx);
      if (goal?.status !== "active") return;
      const message = event.message as unknown as {
        role?: string;
        stopReason?: string;
        content?: unknown;
        usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
      };
      if (!message) return;
      // Repeated tool-free replies: identical text in three consecutive completed turns.
      const signature = assistantReplySignature(message as Record<string, unknown>);
      if (signature) {
        if (signature === lastReplySignature) repeatedReplies += 1;
        else {
          lastReplySignature = signature;
          repeatedReplies = 1;
        }
      } else {
        lastReplySignature = undefined;
        repeatedReplies = 0;
      }
      // Usage comes from Pi; without usage the goal falls back to turns/time limits.
      if (goal.tokenBudget === undefined || !message.usage) return;
      const usage = message.usage;
      const input = Number(usage.input ?? 0) + Number(usage.cacheWrite ?? 0);
      const output = Number(usage.output ?? 0);
      const cacheRead = Number(usage.cacheRead ?? 0);
      const added = Math.max(0, input) + Math.max(0, output) + Math.max(0, cacheRead);
      if (!Number.isFinite(added) || added <= 0) return;
      save({
        ...goal,
        tokensUsed: (goal.tokensUsed ?? 0) + added,
        tokensFromCache: (goal.tokensFromCache ?? 0) + Math.max(0, cacheRead),
      });
    });
    pi.on("before_agent_start", (event, ctx) => {
      if (event.messageType !== "custom") {
        noProgress = 0;
        continuations = 0;
        lastReplySignature = undefined;
        repeatedReplies = 0;
      }
      let goal = currentGoal(ctx);
      // A new user turn is user authorization to continue an automatically interrupted run.
      // An explicit /goal pause and a reopened session still require /goal resume.
      if (event.messageType === "user" && goal && isInterruptedPause(goal)) {
        goal = { ...goal, status: "active" };
        delete goal.reason;
        delete goal.pauseKind;
        save(goal);
      }
      if (event.messageType !== "custom" && goal?.status === "blocked" && goal.waitingForAnswer) {
        goal = { ...goal, status: "active", waitingForAnswer: false };
        delete goal.reason;
        save(goal);
      }
      configureTools(goal?.status === "active");
      if (goal?.status === "active")
        event.systemPromptOptions.appendSystemPrompt += `\nActive user goal: ${goal.objective}\nContinue the authorized work until verified.${
          goal.timeLimitMs !== undefined
            ? " A timer is active: keep polishing and making concrete improvements until it reaches 00:00; do not call goal_status complete while time remains."
            : ""
        } Keep task_checklist aligned with all user requirements. Use goal_status complete only with evidence${goal.timeLimitMs !== undefined ? " and an expired timer" : ""}, or blocked for a concrete user decision. Never bypass Stop, approvals, or denied tools.`;
    });
    pi.on("tool_call", (_event, ctx) => {
      const goal = currentGoal(ctx);
      if (goal?.status !== "active") return;
      if (
        goal.budgetFinalTurn ||
        (goal.tokenBudget !== undefined && (goal.tokensUsed ?? 0) >= goal.tokenBudget) ||
        (goal.deadlineAt !== undefined && Date.now() >= goal.deadlineAt)
      )
        return {
          block: true,
          reason:
            "Wrap-up turn: budget or deadline is exhausted. Do not start new steps or tools; summarize what is done, what remains, and any blockers for the user.",
        };
      if (goal.timeLimitMs === undefined) return;
      if ((timerRemaining(goal) ?? 0) > 0) return;
      if (goal.timerFinalTurn)
        return {
          block: true,
          reason:
            "Time is up. Do not start new steps or tools; summarize what is done, what remains, and any blockers for the user.",
        };
      return {
        block: true,
        reason:
          "Goal time limit reached. Do not start new steps or tools; finish the current step and summarize what is done, what remains, and any blockers for the user.",
      };
    });
    pi.on("tool_result", (event, ctx) => {
      if (event.toolName === "ask_user" && !event.isError) {
        const goal = currentGoal(ctx);
        if (goal?.status === "active")
          save({
            ...goal,
            status: "blocked",
            waitingForAnswer: true,
            reason: "Waiting for the user's answer. The next user turn can continue this goal.",
          });
        return;
      }
      if (isProgress(event)) noProgress = 0;
    });
    pi.on("agent_before_settle", async (event, ctx) => {
      const goal = currentGoal(ctx);
      if (goal?.status !== "active") return;
      if (event.outcome !== "completed") {
        save({
          ...goal,
          status: "paused",
          pauseKind: "interrupted",
          reason: "Run stopped or failed; use /goal resume",
        });
        return;
      }
      const remainingMs = timerRemaining(goal);
      if (goal.timeLimitMs !== undefined && (remainingMs ?? 0) <= 0) {
        if (goal.timerFinalTurn || !ctx.model) {
          save({
            ...goal,
            status: "paused",
            pauseKind: "timeout",
            reason: "Time limit reached",
          });
          return;
        }
        save({ ...goal, status: "active", timeRemainingMs: 0, timerFinalTurn: true });
        return {
          continue: true,
          entries: [
            {
              type: "custom_message" as const,
              customType: GOAL_TIME_UP_CUSTOM_TYPE,
              display: true,
              content: GOAL_TIME_UP_MESSAGE,
            },
          ],
        };
      }
      if (!ctx.model) return;
      // Token budget and wall-clock deadline: one wrap-up turn, never auto-complete.
      const tokensExhausted =
        goal.tokenBudget !== undefined && (goal.tokensUsed ?? 0) >= goal.tokenBudget;
      const deadlineExhausted = goal.deadlineAt !== undefined && Date.now() >= goal.deadlineAt;
      if (tokensExhausted || deadlineExhausted) {
        if (goal.budgetFinalTurn || !ctx.model) {
          save({
            ...goal,
            status: "paused",
            pauseKind: "budget",
            reason: tokensExhausted
              ? `Token budget exhausted (${goal.tokensUsed ?? 0}/${goal.tokenBudget})`
              : "Wall-clock deadline reached",
          });
          return;
        }
        save({ ...goal, status: "active", budgetFinalTurn: true });
        return {
          continue: true,
          entries: [
            {
              type: "custom_message" as const,
              customType: GOAL_BUDGET_UP_CUSTOM_TYPE,
              display: true,
              content: `${
                tokensExhausted
                  ? `Token budget exhausted (${goal.tokensUsed ?? 0}/${goal.tokenBudget}).`
                  : "Wall-clock deadline reached."
              } ${GOAL_BUDGET_UP_MESSAGE}`,
            },
          ],
        };
      }
      const timed = goal.timeLimitMs !== undefined;
      // Repeated identical tool-free final replies: stop instead of looping.
      if (repeatedReplies >= REPEATED_REPLY_LIMIT) {
        save({
          ...goal,
          status: "blocked",
          reason: `Repeated identical final reply ${repeatedReplies} turns in a row without tools: the goal is looping. Review the blocker before resuming.`,
        });
        return;
      }
      // Natural stop point: run the goal verifier before asking for another turn.
      let verifierNote = "";
      if (goal.verifyCheck && !goal.verifyPassedAt) {
        const verifier = options.verify;
        if (!verifier) {
          save({
            ...goal,
            status: "blocked",
            reason: `Goal verifier (${goal.verifyCheck}) is not available here; report the blocker before resuming.`,
          });
          return;
        }
        let outcome: GoalVerifierResult;
        try {
          outcome = await verifier(goal.verifyCheck);
        } catch (error) {
          outcome = {
            success: false,
            command: "",
            output: "",
            setupError: error instanceof Error ? error.message : String(error),
          };
        }
        if (outcome.setupError) {
          // A check that cannot start must not loop the goal.
          save({
            ...goal,
            status: "blocked",
            reason:
              `Goal verifier could not start (${goal.verifyCheck}): ${outcome.setupError}`.slice(
                0,
                600,
              ),
          });
          return;
        }
        if (outcome.success) {
          save({ ...goal, verifyPassedAt: new Date().toISOString() });
          verifierNote = ` The harness verifier \`${outcome.command || goal.verifyCheck}\` passed (${outcome.fromCache ? "cached" : "fresh"}). Complete the checklist with this evidence and call goal_status complete.`;
        } else {
          // Next turn receives the verifier evidence and keeps working.
          verifierNote = ` ${verifierEvidence(outcome, goal.verifyCheck)}`;
        }
      }
      if (!timed) {
        noProgress++;
        if (noProgress >= NO_PROGRESS_LIMIT) {
          save({
            ...goal,
            status: "blocked",
            reason:
              "No change or check after three continuations. Review the blocker before resuming.",
          });
          return;
        }
        if (continuations >= MAX_CONTINUATIONS) {
          save({
            ...goal,
            status: "blocked",
            reason: `Continuation limit (${MAX_CONTINUATIONS}) reached with the goal unfinished. Review the result; /goal resume continues with a fresh limit.`,
          });
          return;
        }
      }
      continuations++;
      return {
        continue: true,
        entries: [
          {
            type: "custom_message" as const,
            customType: "pi-gui.goal-continuation",
            display: true,
            content: `Goal remains active: ${goal.objective}. ${
              timed
                ? "A timer is still running. Continue polishing and completing the next unfinished requirement with concrete improvements; verify each result and do not call goal_status complete while time remains."
                : 'Continue the next unfinished requirement, verify the result, mark task_checklist criteria verified with evidence "latest" or the check call ID, then call goal_status complete.'
            } If an external dependency prevents progress, call goal_status blocked with the specific decision needed. Do not merely repeat a completion claim or redo successful work.${verifierNote}`,
          },
        ],
      };
    });
    pi.on("agent_start", () => {
      inRun = true;
    });
    pi.on("agent_end", () => {
      inRun = false;
      if (deferredDeactivation) {
        deferredDeactivation = false;
        removeGoalTools();
      }
    });
    pi.on("agent_settled", (event, ctx) => {
      const goal = currentGoal(ctx);
      if (event.aborted && goal?.status === "active")
        save({
          ...goal,
          status: "paused",
          pauseKind: "interrupted",
          reason: "Run interrupted; use /goal resume",
        });
    });
    pi.on("session_shutdown", (_event, ctx) => {
      const goal = currentGoal(ctx);
      if (goal?.status === "active") {
        save(goal);
        timerSegment = undefined;
      }
    });
  };
}

/** Default goal extension: goal control without a harness-run verifier. */
export const goalExtension: ExtensionFactory = createGoalExtension();
