import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { repairJsonStringFields } from "./argument-repair.js";
import { isLoopbackModel } from "./local-only.js";
import { installTurnReference } from "./turn-reference.js";
import { toolMayChangeSource } from "./tool-result-freshness.js";
import { checkCommand, isVerificationCommand } from "./verification-command.js";

type Status = "pending" | "verified" | "blocked" | "not_applicable";
interface Criterion {
  id: string;
  check: string;
  status: Status;
  evidence?: string;
  reason?: string;
  revised?: boolean;
}
interface Readiness {
  taskId: string;
  requestId?: string;
  criteria: Criterion[];
  stage?: string;
  next?: string;
}
function evidenceRelevance(row: Criterion, check: string | undefined, command: string): boolean {
  if (check?.startsWith("GUI ")) return row.check === check;
  const kind = /\b(build|builds|test|tests|lint|typecheck|file|files)\b/i
    .exec(row.check)?.[1]
    ?.toLowerCase()
    .replace(/s$/, "");
  if (kind && check && kind !== check.replace(/s$/, "")) return false;
  return Boolean(
    row.reason?.trim() ||
    (kind && (!command || new RegExp(`\\b${kind}(?:s|[\\w:-]*)\\b`, "i").test(command))),
  );
}
const ENTRY = "pi-gui.readiness.v1";
const STATES = ["pending", "verified", "blocked", "not_applicable"];

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** A saved criterion may be updated by id alone, which keeps its check rather than a recalled one. */
function criterion(value: unknown, knownCheck?: unknown): Criterion {
  const row = object(value);
  const status = row?.status ?? "pending";
  const check = row?.check === undefined ? knownCheck : row?.check;
  if (
    !row ||
    typeof row.id !== "string" ||
    !/^[\w-]{1,24}$/.test(row.id) ||
    typeof check !== "string" ||
    !check.trim() ||
    check.length > 180 ||
    typeof status !== "string" ||
    !STATES.includes(status)
  ) {
    throw new Error(
      "Each criterion needs id (1–24 letters/digits), check (1–180 characters), and a valid status.",
    );
  }
  if (
    (status === "blocked" || status === "not_applicable") &&
    (typeof row.reason !== "string" || !row.reason.trim())
  )
    throw new Error("A blocked or not_applicable criterion needs a reason.");
  return {
    id: row.id,
    check: check.trim(),
    status: status as Status,
    ...(typeof row.evidence === "string" ? { evidence: row.evidence.slice(0, 200) } : {}),
    ...(typeof row.reason === "string" ? { reason: row.reason.slice(0, 240) } : {}),
    ...(row.revised === true ? { revised: true } : {}),
  };
}

/** One-line quote for a validation message: enough to identify the offending text. */
function quote(value: string, max = 140): string {
  const text = value.replace(/\s+/g, " ").trim();
  return JSON.stringify(text.length > max ? `${text.slice(0, max - 1)}…` : text);
}

/**
 * Validate observable evidence, without asking another model to judge the answer.
 */
export function updateTaskReadiness(branch: readonly unknown[], input: unknown): Readiness {
  const entries = branch.map(object);
  const user = [...entries].reverse().find((entry) => object(entry?.message)?.role === "user");
  const requestId = typeof user?.id === "string" ? user.id : undefined;
  if (!requestId) throw new Error("Task criteria require a user request in the current branch.");
  const params = object(input) ?? {};
  const previous = [...entries]
    .reverse()
    .find(
      (entry) =>
        entry?.customType === ENTRY &&
        (params.resume === true ||
          object(entry.data)?.requestId === requestId ||
          object(entry.data)?.taskId === requestId),
    );
  const prior = object(previous?.data);
  const taskId = typeof prior?.taskId === "string" ? prior.taskId : requestId;
  const saved = prior?.criteria;
  const rows = new Map<string, Criterion>();
  let lastEdit = entries.findIndex((entry) => entry?.id === taskId);
  const calls = new Map<string, string>();
  const latestGuiChecks = new Map<string, number>();
  const results = new Map<
    string,
    { index: number; success: boolean; verified: boolean; check?: string }
  >();
  entries.forEach((entry, index) => {
    const message = object(entry?.message);
    if (message?.role === "assistant" && Array.isArray(message.content)) {
      for (const value of message.content) {
        const call = object(value);
        const command = object(call?.arguments)?.command;
        if (
          call?.type === "toolCall" &&
          typeof call.id === "string" &&
          ["bash", "powershell"].includes(String(call.name)) &&
          typeof command === "string"
        )
          calls.set(call.id, command);
      }
    }
    if (message?.role !== "toolResult") return;
    const guiCheck = object(object(message.details)?.verification)?.check;
    if (message.toolName === "computer_use" && typeof guiCheck === "string")
      latestGuiChecks.set(guiCheck, index);
    if (["edit", "write"].includes(String(message.toolName))) lastEdit = Math.max(lastEdit, index);
    if (
      message.toolName === "computer_use" &&
      object(object(message.details)?.computerUse)?.mutated === true
    )
      lastEdit = Math.max(lastEdit, index);
    // A shell command can write before failing. Its own result may verify the new
    // state, but evidence from earlier commands must no longer be trusted. A known
    // verification command is exempt: build/test/typecheck must not invalidate itself.
    if (
      !(typeof message.toolCallId === "string" && isVerificationCommand(calls.get(message.toolCallId) ?? "")) &&
      toolMayChangeSource(String(message.toolName), message.details)
    )
      lastEdit = Math.max(lastEdit, index - 1);
    if (typeof message.toolCallId === "string")
      results.set(message.toolCallId, {
        index,
        success: message.isError === false,
        ...(typeof object(object(message.details)?.verification)?.check === "string"
          ? { check: String(object(object(message.details)?.verification)?.check) }
          : {}),
        verified:
          (message.toolName === "project_verify" || message.toolName === "computer_use") &&
          object(object(message.details)?.verification)?.success === true,
      });
  });
  const evidenceHint = (() => {
    const eligible = [...results.entries()]
      .filter(
        ([id, result]) =>
          result.success &&
          result.index > lastEdit &&
          (result.verified || isVerificationCommand(calls.get(id) ?? "")),
      )
      .sort((left, right) => right[1].index - left[1].index)
      .slice(0, 3)
      .map(([id, result]) => {
        const command = calls.get(id);
        return `${id}${
          command ? ` (${quote(command, 80)})` : result.check ? ` (${result.check})` : ""
        }`;
      });
    return eligible.length
      ? ` Eligible checks after the last edit: ${eligible.join("; ")}.`
      : " No eligible check has run after the last edit: run the project's typecheck/build/test as one standalone command (in a monorepo use pnpm --filter <package> typecheck; no cd, ; or |) and cite its call ID.";
  })();
  if (Array.isArray(saved)) {
    for (const value of saved) {
      const row = criterion(value);
      const result = results.get(row.evidence ?? "");
      if (
        row.status === "verified" &&
        (!result?.success ||
          result.index <= lastEdit ||
          (result.check?.startsWith("GUI ") &&
            (latestGuiChecks.get(result.check) ?? 0) > result.index) ||
          !evidenceRelevance(row, result.check, calls.get(row.evidence ?? "") ?? "") ||
          (!result.verified && !checkCommand(calls.get(row.evidence ?? "") ?? "", row.reason)))
      ) {
        row.status = "pending";
        row.reason =
          result && result.index > lastEdit
            ? "Evidence relevance needs review. Verify the criterion again."
            : "Code changed after this check. Verify the criterion again.";
        delete row.evidence;
      }
      rows.set(row.id, row);
    }
  }
  const updates = object(input)?.criteria;
  if (
    updates !== undefined &&
    (!Array.isArray(updates) || updates.length < 1 || updates.length > 8)
  ) {
    throw new Error("Provide 1–8 criteria, or omit criteria to read the current checklist.");
  }
  if (Array.isArray(updates)) {
    for (const value of updates) {
      const requested = object(value);
      const original = rows.get(String(requested?.id));
      if (requested?.remove === true) {
        if (!original)
          throw new Error(`Criterion "${String(requested?.id)}" does not exist.`);
        if (typeof requested.reason !== "string" || !requested.reason.trim())
          throw new Error(`Removing criterion "${original.id}" needs a reason.`);
        if (original.status === "verified")
          throw new Error(
            `Criterion "${original.id}" is verified; keep it or start a new task instead of removing it.`,
          );
        rows.delete(original.id);
        continue;
      }
      const row = criterion(value, original?.check);
      if (original && original.check !== row.check) {
        if (original.status === "verified")
          throw new Error(
            `Criterion "${row.id}" is verified; its acceptance text is fixed. Start a new task or add a separate criterion for a different check.`,
          );
        if (requested?.revised !== true)
          throw new Error(
            `Criterion "${row.id}" would change its acceptance text. Send revised:true with a reason and evidence from a successful check call; the old text stays intact otherwise.`,
          );
        if (typeof requested.reason !== "string" || !requested.reason.trim())
          throw new Error(`Criterion "${row.id}": revising the check text needs a reason.`);
        const revision = results.get(
          typeof requested.evidence === "string" ? requested.evidence : "",
        );
        if (!revision?.success)
          throw new Error(
            `Criterion "${row.id}": revising the check text needs evidence from a successful check call. Run the check and cite its call ID.`,
          );
      }
      if (row.status === "verified") {
        const result = results.get(row.evidence ?? "");
        if (!row.evidence)
          throw new Error(
            `Criterion "${row.id}": verified needs evidence set to the tool-call ID of a standalone check (build/test/typecheck) run after the last edit.${evidenceHint}`,
          );
        if (!result)
          throw new Error(
            `Criterion "${row.id}": evidence "${row.evidence}" is not a tool call in this thread. Cite the ID of the successful check call.${evidenceHint}`,
          );
        if (!result.success)
          throw new Error(
            `Criterion "${row.id}": evidence call ${row.evidence} failed; verified requires a successful check. Fix the failure and rerun the check.${evidenceHint}`,
          );
        if (!result.verified && !checkCommand(calls.get(row.evidence) ?? "", row.reason)) {
          const ran = calls.get(row.evidence);
          throw new Error(
            `Criterion "${row.id}": evidence call ${row.evidence} ran ${
              ran ? quote(ran) : "no command"
            }, which is not a standalone verification command (compound commands, listings and file reads do not count). A successful check must be one command run after the last edit; cite its ID.${
              row.reason ? "" : " For a custom command, add reason explaining what it checks."
            }${evidenceHint}`,
          );
        }
        if (
          result.index <= lastEdit ||
          (result.check?.startsWith("GUI ") &&
            (latestGuiChecks.get(result.check) ?? 0) > result.index)
        )
          throw new Error(
            `Criterion "${row.id}": evidence call ${row.evidence} ran before the last code change; a successful check must run after the last edit. Rerun it and cite the new call ID.${evidenceHint}`,
          );
        if (!evidenceRelevance(row, result.check, calls.get(row.evidence) ?? ""))
          throw new Error(
            `Criterion "${row.id}": evidence call ${row.evidence} does not match this criterion (evidence relevance is unclear). Explain in reason which part it proves, or run a check that does.`,
          );
      }
      rows.set(row.id, row);
    }
  }
  if (!rows.size || rows.size > 8) throw new Error("A task needs 1–8 criteria.");
  const checkpoint: { stage?: string; next?: string } = {};
  for (const key of ["stage", "next"] as const) {
    const value = params[key] ?? prior?.[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > 180)
      throw new Error(`${key} must be text up to 180 characters.`);
    if (value.trim()) checkpoint[key] = value.trim();
  }
  return { taskId, requestId, criteria: [...rows.values()], ...checkpoint };
}

/**
 * Session 01a247f7: the model answered the checkpoint gate with a 200+ character stage and next,
 * both calls were rejected, and it kept exploring for 16 minutes without a single edit. The text
 * limit is cosmetic, so clamp it before validation instead of failing the whole call.
 */
export function clampChecklistText(args: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  const clamped: Record<string, unknown> = { ...(args as Record<string, unknown>) };
  for (const key of ["stage", "next"] as const) {
    const value = clamped[key];
    if (typeof value === "string" && value.length > 180)
      clamped[key] = `${value.slice(0, 179).trimEnd()}…`;
  }
  return clamped;
}

export const taskReadinessExtension: ExtensionFactory = (pi) => {
  const setReference = installTurnReference(pi);
  const show = (state: Readiness) => {
    const verified = state.criteria.filter((row) => row.status === "verified").length;
    pi.appendEntry("pi-gui.card", {
      key: `readiness-${state.taskId}`,
      title: "Task checks",
      subtitle: `${state.stage ? `${state.stage} · ` : ""}${verified}/${state.criteria.length} verified`,
      tone: verified === state.criteria.length ? "success" : "neutral",
      rows: [
        ...state.criteria.map((row) => ({
          label: row.check,
          value: `${row.status.replaceAll("_", " ")}${row.revised ? " · revised" : ""}${row.reason ? ` · ${row.reason}` : ""}`,
        })),
        ...(state.next ? [{ label: "Next", value: state.next }] : []),
      ],
      actions: [],
    });
  };
  pi.on("before_agent_start", (event, ctx) => {
    if (!ctx.model || !isLoopbackModel(ctx.model)) return;
    let checkpoint = "";
    try {
      const last = updateTaskReadiness(ctx.sessionManager.getBranch(), { resume: true });
      if (last.criteria.some((row) => row.status === "pending" || row.status === "blocked")) {
        checkpoint = `\nPrevious task checkpoint (reference data; use resume:true only if continuing that task): ${JSON.stringify({ stage: last.stage, next: last.next, remaining: last.criteria.filter((row) => row.status === "pending" || row.status === "blocked").map((row) => row.check) }).slice(0, 700)}\nEach remaining criterion needs command evidence; if one cannot be proved by a command, mark it not_applicable with a reason or remove it with remove:true.`;
      }
    } catch {
      /* A new chat has no checkpoint. */
    }
    if (checkpoint) setReference(checkpoint);
  });
  pi.registerTool({
    name: "task_checklist",
    label: "Task checks",
    exposure: "deferred",
    defaultActive: false,
    description: `Record or read completion criteria for the current request. Each criterion must be observable by a command or tool call (build, test, file check, project_verify); never create criteria for clarification, questions or user answers - those are not verifiable. If an existing criterion cannot be proved by a command (for example an older clarification item), mark it not_applicable with a reason or remove it with {"id":"...","remove":true,"reason":"..."}; never mark it verified. Verified requires a successful standalone check tool-call ID after final edits; compound commands and listings do not count. If evidence is rejected, the error lists eligible check call IDs - cite one of them. For a criterion without build/test/lint in its text, add reason stating which part of the criterion the check proves. Corrections to an existing check text need revised:true, a reason and evidence from a successful check. Omit criteria to read. Updates merge by id and need only id with the new status. Example: {"criteria":[{"id":"build","check":"Build passes","status":"verified","evidence":"actual-call-id"}]} or {"criteria":[{"id":"scroll","status":"verified","evidence":"call-id","reason":"the test asserts jumpToLatest runs after submit"}]}.`,
    prepareArguments: (args) =>
      clampChecklistText(repairJsonStringFields(args, ["criteria"])) as never,
    parameters: {
      type: "object",
      properties: {
        resume: {
          type: "boolean",
          description: "Continue the previous task across a follow-up request",
        },
        stage: { type: "string", maxLength: 180, description: "Current stage" },
        next: { type: "string", maxLength: 180, description: "Next step; empty to clear" },
        criteria: {
          type: "array",
          minItems: 1,
          maxItems: 8,
          items: {
            type: "object",
            // check is required for a new criterion; an update names only the id.
            required: ["id"],
            properties: {
              id: { type: "string", pattern: "^[a-zA-Z0-9_-]{1,24}$" },
              check: {
                type: "string",
                minLength: 1,
                maxLength: 180,
                description:
                  "Acceptance text; required for a new criterion. Editable until the criterion is verified.",
              },
              status: { type: "string", enum: STATES },
              evidence: { type: "string", description: "Successful check tool-call ID" },
              revised: {
                type: "boolean",
                description:
                  "Correct an existing check text; requires reason and evidence from a successful check",
              },
              remove: {
                type: "boolean",
                description: "Remove an obsolete criterion (needs reason); rejected when verified",
              },
              reason: {
                type: "string",
                maxLength: 240,
                description:
                  "Why blocked/not applicable, what a custom check verifies, or which part of the criterion the check proves",
              },
            },
          },
        },
      },
    },
    async execute(_id, params, _signal, _update, ctx) {
      const state = updateTaskReadiness(ctx.sessionManager.getBranch(), params);
      pi.appendEntry(ENTRY, state);
      show(state);
      return {
        content: [
          {
            type: "text",
            text: [
              state.stage && `Stage: ${state.stage}`,
              ...state.criteria.map(
                (row) =>
                  `${row.id}: ${row.status}${row.evidence ? ` evidence ${row.evidence}` : ""}${!object(params)?.criteria ? ` — ${row.check}` : ""}${row.reason ? ` (${row.reason})` : ""}`,
              ),
              state.next && `Next: ${state.next}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
        details: state,
      };
    },
  });
  // The settle scan is incremental: the branch is append-only, so each settle
  // examines only entries added since the last settle. Without an active task
  // checklist for the current request this is O(1) instead of a full O(branch)
  // scan per turn.
  let seenEntries = 0;
  let lastUserId: string | undefined;
  let taskActiveForLastUser = false;
  pi.on("agent_before_settle", (_event, ctx) => {
    const branch = ctx.sessionManager.getBranch();
    const fresh = seenEntries <= branch.length ? branch.slice(seenEntries) : branch;
    seenEntries = branch.length;
    for (const entry of fresh) {
      if (entry.type === "message" && entry.message.role === "user") {
        lastUserId = typeof entry.id === "string" ? entry.id : lastUserId;
        taskActiveForLastUser = false;
        continue;
      }
      if (entry.type === "custom" && entry.customType === ENTRY) {
        const data = object(entry.data);
        if (lastUserId && (data?.taskId === lastUserId || data?.requestId === lastUserId))
          taskActiveForLastUser = true;
      }
    }
    if (!taskActiveForLastUser) return;
    show(updateTaskReadiness(branch, {}));
  });
  pi.on("tool_result", (event, ctx) => {
    if (!event.isError || !ctx.model || !isLoopbackModel(ctx.model)) return;
    const text = event.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    const hint = /ENOENT|no such file|cannot find.*path/i.test(text)
      ? `List existing workspace paths with ${process.platform === "win32" ? "powershell (Get-ChildItem -Force)" : "bash"} before retrying; do not guess the same missing path again.`
      : event.toolName === "edit" && /not find|not match|multiple|exact/i.test(text)
        ? "Read the affected file range again, then use a unique exact match for edit."
        : undefined;
    if (!hint || text.includes(hint)) return;
    return {
      content: [...event.content, { type: "text", text: `Hint: ${hint}` }],
      ...(event.structuredContent !== undefined
        ? { structuredContent: event.structuredContent }
        : {}),
    };
  });
};
