import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isOmissionNotice } from "./context-assets.js";
import { isLoopbackModel } from "./local-only.js";
import { toolConfirmedSourceChange } from "./tool-result-freshness.js";
import { successfulSourceCalls } from "./transcript-assets.js";
import { RecoveryTracker } from "./recovery-state.js";
import { runsVerificationCommand } from "./verification-command.js";

const EXPLORATION = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "project_pointers",
  "bash",
  "powershell",
]);

/** Read/search/shell calls allowed between two changed task checkpoints. */
const EXPLORATION_LIMIT = 48;

/** An identical call failing this many times is blocked instead of being sent again. */
const REPEATED_FAILURE_LIMIT = 2;

/** Canonical call signature so reordered keys still count as the same call. */
function callSignature(toolName: string, input: Record<string, unknown>): string {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, item]) => [key, stable(item)]),
      );
    return value;
  };
  return `${toolName}\u0000${JSON.stringify(stable(input))}`;
}

/** Lessons describe an observed failure; they never execute a repaired command. */
export function toolFailureLesson(text: string): string | undefined {
  if (/Get-Content/i.test(text) && /Offset/i.test(text) && /parameter|параметр/i.test(text))
    return "Get-Content has no -Offset parameter. Use read with path, offset and limit for file ranges.";
  if (/Select-Object/i.test(text) && /First/i.test(text) && /argument|аргумент/i.test(text))
    return "Select-Object -First requires a number. Correct the missing argument once; reuse the working form.";
  if (/Measure-Object/i.test(text) && /parameter|параметр/i.test(text))
    return "Count files, bytes and lines separately. File Length is bytes, not line count; do not combine -Line with -Sum.";
  if (/PathNotFound|ObjectNotFound|Cannot find path|не удается найти путь/i.test(text))
    return "The attempted path was not found. List its known parent once, use the actual returned path and read it; do not invent another location.";
  if (
    /Select-String/i.test(text) &&
    /Recurse/i.test(text) &&
    /parameter|параметр|cannot be found|не удается/i.test(text)
  )
    return "Select-String has no -Recurse parameter. Use the grep tool, or enumerate with Get-ChildItem -Recurse -Filter *.ts | Select-String -Pattern <pattern>.";
  if (/TerminatorExpectedAtEndOfString|ParserError/i.test(text))
    return "The shell command did not parse. Correct quoting once or use the file tool; do not treat this as a source-code failure.";
  if (/\berror TS2307\b|Cannot find module .* or its corresponding type declarations/i.test(text))
    return "TypeScript cannot resolve that import. Fix the path or install the dependency, then rerun typecheck; do not change unrelated types.";
  if (/\b(?:MODULE_NOT_FOUND|Cannot find module)\b/i.test(text))
    return "A module path did not resolve. Check the import path and whether the package is installed; fix that one line, then rerun the same check.";
  if (/\bModuleNotFoundError\b/i.test(text))
    return "The Python module is not installed in this interpreter. Install it or use an available module; do not retry the same command unchanged.";
  if (/\bEADDRINUSE\b/i.test(text))
    return "That port is already in use. Stop the previous process or choose another port, then retry once.";
  if (/\bENOENT\b.*\bno such file or directory\b/i.test(text))
    return "The path does not exist. List its known parent once and use a returned path; do not invent another location.";
  return undefined;
}

/**
 * The context projection replaces old write arguments with a notice. A model may copy that notice
 * back as file content, so it is stopped before it reaches the file; replacing it in oldText stays allowed.
 */
function copiedOmissionNotice(
  toolName: string,
  input: Record<string, unknown>,
): "write" | "edit" | undefined {
  if (toolName === "write") return isOmissionNotice(input.content) ? "write" : undefined;
  if (toolName !== "edit") return undefined;
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  return edits.some((edit) => isOmissionNotice((edit as Record<string, unknown> | null)?.newText))
    ? "edit"
    : undefined;
}

export function createLocalWorkflowCheckpointExtension(
  recovery: RecoveryTracker,
): ExtensionFactory {
  return (pi) => {
    recovery.attach(pi);
    let exploration = 0;
    let checkpoint = "";
    const failures = new Map<string, { message: string; count: number }>();
    const pending = new Set<string>();
    const signatures = new Map<string, string>();
    const verificationCalls = new Set<string>();
    // Calls blocked here never executed, so their results are not exploration.
    const suppressed = new Set<string>();
    const redirectedReads = new Set<string>();
    const redirect = (command: string, reason: string, toolCallId: string) => {
      const key = command.trim();
      if (redirectedReads.has(key)) return;
      redirectedReads.add(key);
      recovery.ignore(toolCallId);
      pending.delete(toolCallId);
      suppressed.add(toolCallId);
      if (redirectedReads.size > 64) redirectedReads.delete(redirectedReads.values().next().value!);
      return { block: true, reason };
    };
    const reset = () => {
      exploration = 0;
      pending.clear();
      signatures.clear();
      verificationCalls.clear();
      failures.clear();
    };
    pi.on("before_agent_start", () => {
      reset();
      checkpoint = "";
      redirectedReads.clear();
      suppressed.clear();
    });
    pi.on("tool_call", (event, ctx) => {
      if (!ctx.model || !isLoopbackModel(ctx.model)) return;
      const deny = (reason: string) => {
        const verdict = recovery.block(
          ctx,
          reason,
          typeof event.toolCallId === "string" ? event.toolCallId : undefined,
        );
        if (verdict.terminate && verdict.counted) {
          pi.sendMessage({
            customType: "pi-gui.run-stopped",
            display: true,
            content: `Run stopped at a task checkpoint: ${reason}`,
          });
          ctx.ui?.notify(
            "Recovery budget exhausted. Unfinished work remains in the thread.",
            "warning",
          );
        }
        const text =
          verdict.needsUser && !verdict.terminate
            ? `${reason} Recovery budget exhausted: call ask_user with the blocker and 2-3 concrete options; the same action stays blocked.`
            : reason;
        return {
          block: true,
          ...(verdict.terminate ? { terminate: true } : {}),
          reason: text,
        };
      };
      const copied = copiedOmissionNotice(event.toolName, event.input);
      if (copied) {
        recovery.ignore(typeof event.toolCallId === "string" ? event.toolCallId : undefined);
        const path =
          "path" in event.input && typeof event.input.path === "string" ? event.input.path : "";
        const earlier = successfulSourceCalls(ctx.sessionManager.getBranch()).find(
          (call) => call.name === "write" && call.path === path,
        );
        return {
          block: true,
          reason: `You copied the service notice that replaces omitted history instead of ${
            copied === "write"
              ? "file content; nothing was written"
              : "replacement text; nothing was changed"
          }. ${
            earlier
              ? `The last successful write to this path is call ${earlier.id}: read it with transcript_output({"id":${JSON.stringify(earlier.id)},"source":"arguments","field":"/content","offset":0}); load transcript_output with tool_search first. The file on disk was not changed by this call, so read it for its current content.`
              : "No earlier write to this path exists in this branch: compose the real content."
          }`,
        };
      }
      // A model can resend one rejected call for many turns (session 01a24fae: 12 identical
      // task_checklist calls). The exploration guard counts only read/search/shell, so stop
      // the exact repeat here instead of letting the turn burn on the same failure.
      const signature = callSignature(event.toolName, event.input as Record<string, unknown>);
      const failure = failures.get(signature);
      if (failure && failure.count >= REPEATED_FAILURE_LIMIT) {
        if (typeof event.toolCallId === "string") suppressed.add(event.toolCallId);
        return deny(
          `This exact call already failed ${failure.count} times with the same error: "${failure.message}". Do not resend it unchanged. Change the arguments or the approach${
            event.toolName === "task_checklist"
              ? "; fix the criterion or evidence named in the error, or mark an unverifiable criterion not_applicable with a reason"
              : ""
          }.`,
        );
      }
      if (typeof event.toolCallId === "string") signatures.set(event.toolCallId, signature);
      const command = "command" in event.input ? event.input.command : undefined;
      // A build/test/typecheck command is the evidence a checkpoint needs, so the
      // exploration gate must never block it: that would deadlock the checklist.
      const verification =
        typeof command === "string" &&
        ["bash", "powershell"].includes(event.toolName) &&
        runsVerificationCommand(command);
      if (verification && typeof event.toolCallId === "string")
        verificationCalls.add(event.toolCallId);
      // A deferred checklist can be loaded with tool_search; an unregistered one cannot.
      if (
        pi.getAllTools().some((tool) => tool.name === "task_checklist") &&
        !verification &&
        EXPLORATION.has(event.toolName) &&
        exploration + pending.size >= EXPLORATION_LIMIT
      ) {
        if (typeof event.toolCallId === "string") suppressed.add(event.toolCallId);
        return deny(
          `${EXPLORATION_LIMIT} completed or in-flight read/search/shell requests without a changed task checkpoint. This is an INTERMEDIATE checkpoint, not final verification: call task_checklist (load it with tool_search first if it is not active) to update stage and next with findings and the next missing fact; keep criteria pending, do not mark them verified now. Create 1-8 observable criteria if no checklist exists. Then retry the blocked calls still needed for the authorized task. An unchanged checklist does not advance it. This blocked call did not execute: do not infer unread content from filenames or patterns. For an analysis task, deliver the report when sufficient. This does not authorize edits or require code changes.`,
        );
      }
      if (EXPLORATION.has(event.toolName) && !verification && typeof event.toolCallId === "string")
        pending.add(event.toolCallId);
      if (!["bash", "powershell"].includes(event.toolName)) return;
      if (typeof command !== "string") return;
      const active = pi.getActiveTools();
      if (
        (active.includes("edit") || active.includes("write")) &&
        /(?:^|\||;|\r?\n)\s*(?:Set-Content|Out-File)\b[^\r\n]*\.(?:cjs|mjs|js|jsx|ts|tsx|css|html)\b/i.test(
          command,
        )
      )
        return redirect(
          command,
          "Use the active edit or write tool to change source code instead of a shell heredoc or Set-Content/Out-File. This keeps edits tracked and avoids encoding changes. If this shell behavior itself is explicitly required, retry the same command once.",
          event.toolCallId,
        );
      if (
        (active.includes("edit") || active.includes("write")) &&
        /^\s*node(?:\.exe)?\s+.*(?:-e|--eval)\b/.test(command) &&
        /\.readFileSync\s*\(/.test(command) &&
        /\.replace\s*\(/.test(command) &&
        /\.writeFileSync\s*\(/.test(command)
      )
        return redirect(
          command,
          "Use the active edit or write tool for this source replacement, preserving tracked changes and exact matches. Keep shell commands for checks or processing. If the shell-specific behavior itself is explicitly required, retry the same command once.",
          event.toolCallId,
        );
      if (process.platform !== "win32" || !active.includes("read")) return;
      // Redirect only a single literal file read. Pipelines, processing, variables,
      // wildcards and compound commands retain normal shell semantics.
      const match =
        /^\s*Get-Content\s+(?:(?:-LiteralPath|-Path)\s+)?(?:"([^"`$]+)"|'([^']+)'|([^\s'";$`|&()]+))\s*$/i.exec(
          command,
        );
      const path = match?.[1] ?? match?.[2] ?? match?.[3];
      if (path && !/[?*\[\]]/.test(path) && !path.startsWith("-")) {
        return redirect(
          command,
          `Use the active read tool with path ${JSON.stringify(path)}. It preserves UTF-8, range controls and Pi's read-file tracking. Shell pipelines and actual processing remain available. If shell-specific semantics are required, retry the same explicit command once.`,
          event.toolCallId,
        );
      }
    });
    pi.on("tool_result", (event, ctx) => {
      if (!ctx.model || !isLoopbackModel(ctx.model)) return;
      const signature =
        signatures.get(event.toolCallId) ??
        callSignature(event.toolName, (event.input ?? {}) as Record<string, unknown>);
      signatures.delete(event.toolCallId);
      if (typeof event.toolCallId === "string" && suppressed.delete(event.toolCallId)) return;
      pending.delete(event.toolCallId);
      const verification = verificationCalls.delete(event.toolCallId);
      if (event.isError) {
        const text = event.content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 240);
        const previous = failures.get(signature);
        failures.set(signature, {
          message: text || previous?.message || "the call failed",
          count: (previous?.count ?? 0) + 1,
        });
      } else {
        failures.delete(signature);
      }
      if (
        !event.isError &&
        (["edit", "write"].includes(event.toolName) || toolConfirmedSourceChange(event.details))
      )
        reset();
      if (
        !event.isError &&
        event.toolName === "task_checklist" &&
        event.details &&
        typeof event.details === "object"
      ) {
        const data = event.details as Record<string, unknown>;
        const key = JSON.stringify({ stage: data.stage, next: data.next, criteria: data.criteria });
        if (
          key !== checkpoint &&
          (data.stage || data.next || (Array.isArray(data.criteria) && data.criteria.length))
        ) {
          // Any accepted checklist update is a checkpoint: clear exploration pressure and
          // ignored-reminder strikes, even when only the wording of `next` changed.
          checkpoint = key;
          reset();
        }
      }
      if (EXPLORATION.has(event.toolName) && !verification) exploration++;
      if (!event.isError || !["bash", "powershell"].includes(event.toolName)) return;
      const text = event.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n");
      const lesson = toolFailureLesson(text);
      if (!lesson || text.includes(`[Workflow repair] ${lesson}`)) return;
      return {
        content: [...event.content, { type: "text" as const, text: `[Workflow repair] ${lesson}` }],
        ...(event.structuredContent !== undefined
          ? { structuredContent: event.structuredContent }
          : {}),
      };
    });
  };
}

/** Test/default entry point: each invocation gets its own tracker. */
export const localWorkflowCheckpointExtension: ExtensionFactory = (pi) =>
  createLocalWorkflowCheckpointExtension(new RecoveryTracker())(pi);
