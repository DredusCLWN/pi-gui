import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isOmissionNotice } from "./context-assets.js";
import { isLoopbackModel } from "./local-only.js";
import { toolConfirmedSourceChange } from "./tool-result-freshness.js";
import { successfulSourceCalls } from "./transcript-assets.js";

const EXPLORATION = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "project_pointers",
  "bash",
  "powershell",
]);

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

export const localWorkflowCheckpointExtension: ExtensionFactory = (pi) => {
  let exploration = 0;
  let blocked = 0;
  let blockedThisTurn = false;
  let checkpoint = "";
  let checkpointProgress = "";
  const pending = new Set<string>();
  // Calls blocked here never executed, so their results are not exploration.
  const suppressed = new Set<string>();
  const redirectedReads = new Set<string>();
  const redirect = (command: string, reason: string, toolCallId: string) => {
    const key = command.trim();
    if (redirectedReads.has(key)) return;
    redirectedReads.add(key);
    pending.delete(toolCallId);
    suppressed.add(toolCallId);
    if (redirectedReads.size > 64) redirectedReads.delete(redirectedReads.values().next().value!);
    return { block: true, reason };
  };
  const reset = (keepStrikes = false) => {
    exploration = 0;
    blocked = keepStrikes ? blocked : 0;
    blockedThisTurn = false;
    pending.clear();
  };
  pi.on("before_agent_start", () => {
    reset();
    checkpoint = "";
    checkpointProgress = "";
    redirectedReads.clear();
    suppressed.clear();
  });
  pi.on("turn_start", () => {
    blockedThisTurn = false;
  });
  pi.on("tool_call", (event, ctx) => {
    if (!ctx.model || !isLoopbackModel(ctx.model)) return;
    const copied = copiedOmissionNotice(event.toolName, event.input);
    if (copied) {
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
    // A deferred checklist can be loaded with tool_search; an unregistered one cannot.
    if (
      pi.getAllTools().some((tool) => tool.name === "task_checklist") &&
      EXPLORATION.has(event.toolName) &&
      exploration + pending.size >= 24
    ) {
      if (typeof event.toolCallId === "string") suppressed.add(event.toolCallId);
      if (!blockedThisTurn) {
        blocked++;
        blockedThisTurn = true;
      }
      const terminate = blocked >= 3;
      if (terminate) {
        // The abort itself surfaces as "This operation was aborted"; leave the real reason in the thread.
        pi.sendMessage({
          customType: "pi-gui.run-stopped",
          display: true,
          content:
            "Run stopped: exploration continued without a changed task checkpoint after three reminders. Completed findings and unfinished criteria stay in the thread; send a new message to continue.",
        });
        ctx.ui?.notify(
          "Exploration stopped after three ignored task-checkpoint reminders. Unfinished work remains available in the thread.",
          "warning",
        );
        ctx.abort();
      }
      return {
        block: true,
        ...(terminate ? { terminate: true } : {}),
        reason: terminate
          ? "Exploration continued without a changed task checkpoint after repeated reminders. Report completed findings, unfinished work and the specific blocker; do not claim implementation or verification."
          : "24 completed or in-flight read/search/shell requests without a changed task checkpoint. This is an INTERMEDIATE checkpoint, not final verification: call task_checklist (load it with tool_search first if it is not active) to update stage and next with findings and the next missing fact; keep criteria pending, do not mark them verified now. Create 1-8 observable criteria if no checklist exists. Then retry the blocked calls still needed for the authorized task. An unchanged checklist does not advance it. This blocked call did not execute: do not infer unread content from filenames or patterns. For an analysis task, deliver the report when sufficient. This does not authorize edits or require code changes.",
      };
    }
    if (EXPLORATION.has(event.toolName) && typeof event.toolCallId === "string")
      pending.add(event.toolCallId);
    if (!["bash", "powershell"].includes(event.toolName)) return;
    const command = "command" in event.input ? event.input.command : undefined;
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
    if (typeof event.toolCallId === "string" && suppressed.delete(event.toolCallId)) return;
    pending.delete(event.toolCallId);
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
        // A reworded next may continue exploring, but only a new stage or a criterion that
        // changed status clears ignored-reminder strikes.
        const progress = JSON.stringify({
          stage: data.stage,
          criteria: Array.isArray(data.criteria)
            ? (data.criteria as unknown[]).map((criterion) =>
                typeof criterion === "object" && criterion !== null
                  ? [
                      (criterion as Record<string, unknown>).id,
                      (criterion as Record<string, unknown>).status,
                    ]
                  : criterion,
              )
            : data.criteria,
        });
        const reworded = progress === checkpointProgress;
        checkpoint = key;
        checkpointProgress = progress;
        reset(reworded);
      }
    }
    if (EXPLORATION.has(event.toolName)) exploration++;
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
