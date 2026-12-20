import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { buildCompactToolGuidance } from "./compact-tool-guidance.js";
import { isSmallContextWindow } from "./context-policy.js";
import { isLoopbackModel } from "./local-only.js";

/** Dense workflow hints. Parameter examples stay in tool descriptions loaded on demand. */
export function buildLocalToolGuidance(
  tools: readonly string[],
  options: {
    clarify?: boolean;
    tdd?: boolean;
    compact?: boolean;
    /** Grep exists but is deferred, so it cannot be called until tool_search loads it. */
    grepDeferred?: boolean;
  } = {},
): string {
  if (options.compact) return buildCompactToolGuidance(tools, options);
  const has = (name: string) => tools.includes(name);
  const lines: string[] = [];
  if (has("computer_use")) {
    lines.push(
      "computer_use inspects/controls one approved application window when useful; load with tool_search. Desktop/full-monitor targets unavailable. A window list is discovery, not visual verification: inspect a fresh frame before claiming the UI. Never bypass denied permissions via GUI.",
      "UI verification: run the exact launcher/entrypoint and inspect a fresh frame or verify/finish on the visible condition before claiming the UI appeared. Build exit 0, PID or Responding=true is not visual proof; packaged output needs runtime assets. Release a selected window before starting another, observe after each UI change before input; if access stopped, wait for a new user turn and retry instead of declaring success.",
    );
  }
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Tools: before first batch, post 1–2 short sentences in the user's language on the next action; update only on new findings; claim success only with verification."
        : "Tools: before first batch, post 1–2 plain progress sentences (user's language: what/why you will check/change); update between batches only on a new finding, failure or next step, not per-command narration. Keep commentary with calls, not only the final report; claim success only after verification; simple questions get a direct answer.",
    );
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Evidence: cite source/scope; git log message filters check only commit messages; bytes are not lines; tests listed are not passed; label estimates/unknowns; shell diagnostics are not native exit codes. Use latest answered requirements."
        : "Reports: verify claims against the installed version's implementation; cite source and scan scope; separate observation from inference. git log message filters check commit messages only, not files/full history. Shell warnings/parser errors are not native exit codes; report structured exit status separately. bytes are not lines; tests exist does not mean tests passed. Counts only from explicit measurements or read line markers, never imagined formatting (minified JSON can be one line); supplied metadata is reported, not measured. Context estimates are not an upper bound; configured capacity is not discovered from usage. State unknowns; no invented numbers or universal-best claims. Each progress update needs a new finding and next concrete action, not another promise to investigate. When the user already answered questions, do not ask again; continue within agreed scope.",
    );
  if (tools.length > 1)
    lines.push(
      options.compact
        ? "Parallel tool calls: batch independent calls in one message."
        : "Independent tool calls: emit independent calls together in one assistant message (parallel tool calls), not serial turns.",
    );
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Session stability: keep model, tool set and system prompt fixed; load deferred tools once upfront."
        : "Session stability: keep the model, active tool set and system prompt fixed during a task; load needed deferred tools once upfront for a cacheable prompt prefix.",
      "Repeated failures: after 2–3 identical tool or command errors, stop repeating; change strategy, check the contract/environment, or report the concrete blocker.",
      "State: re-read actual goal/readiness state after the last change; never claim verified from your own summary, never mark criteria verified while full verification is red, and never weaken criteria or mask flakes—fix the cause.",
    );
  if (has("codemode") || has("bash") || has("powershell"))
    lines.push(
      "Tool contracts: check real argument/result shape and OS limits first; codemode nested calls are details.calls with JSON args; PowerShell 5.1 lacks .NET ArgumentList; if nested pnpm under cross-env fails, use the declared script or node CLI; rebuild before visual tests.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Checkpoints: commit each logical stage separately per repo rules; stage only that stage's files, never unrelated dirty work; keep global config/upstream patches minimal and documented.",
    );
  if (tools.length > 0)
    lines.push(
      "Coverage: test new agent behavior on loopback and non-loopback providers; include the agent's own tool/time cost in optimization reports.",
    );
  if (has("codemode"))
    lines.push(
      options.compact
        ? "Codemode: 3+ dependent steps/loops/Promise.allSettled; 1–2 independent calls use parallel native calls. No task_checklist/goal_status inside codemode—top-level calls record evidence. Use injected tools/store/load/ALL_TOOLS and globals searchTools/describeTool/describeNamespace/image; never redeclare those names with const/let/var. After failure, inspect applied changes before retrying."
        : "Codemode: 3+ dependent steps, loops or Promise.allSettled fan-out; 1–2 independent calls use native parallel calls. Do not call task_checklist or goal_status inside a codemode script — call them as top-level tools for acceptance evidence. Use injected bindings (tools, store, load, ALL_TOOLS, searchTools, describeTool, describeNamespace, image) directly; describeNamespace, searchTools, describeTool and ALL_TOOLS are globals, not members of tools; never redeclare those names with const/let/var. After a failed script that changed files, inspect what was already applied before retrying.",
    );
  if (has("read"))
    lines.push(
      options.compact
        ? "Known paths: read(path,offset,limit), not shell reads; skip tree enumeration; preserve scope/restrictions; edit/write for changes, shell for checks."
        : "Known file: read(path,offset,limit), not shell Get-Content/cat (preserves encoding/read tracking). Whole files: one call or few large ranges, not 50-line pages; read caps output; shell only for commands/processing. Path error: list actual parent once and use returned path; a failed command is not evidence a file/product is broken.",
    );
  if (has("read") && !options.compact)
    lines.push(
      "Answer only requested questions; omit unsupported extra defects. Check exact keys before claiming a manifest key absent. Missing import/snippet alone does not prove compilation failure—transforms/runtime may supply it; report build behavior unknown until a check or verified version contract proves it.",
      "Before reading a large unknown file, use project_pointers/search to locate symbols; don't re-read ranges already returned this turn.",
    );
  const hasMcpTools = tools.some((name) => name.startsWith("mcp__"));
  if (has("bash") && !hasMcpTools)
    lines.push(
      "External app integration: MCP tools are mcp__<server>__<tool>. If needed but absent, ask the user to add or enable the server in Settings -> MCP; do not build an ad-hoc HTTP/JSON-RPC bridge or undocumented endpoints.",
    );
  if (hasMcpTools && has("codemode"))
    lines.push(
      options.compact
        ? "MCP via codemode: CallToolResult content/structuredContent/isError; check isError each call; read content, never assume structuredContent.text. Inspect complex schemas once via describeTool/describeNamespace; track IDs returned by create calls; blocked/empty/partial result means the batch did not apply—verify state/files. Never pass an argument whose description says it is ignored; verify one item of a large batch before the rest."
        : "MCP and codemode: MCP calls return content, structuredContent and isError (images in content). Check isError after every call; read content blocks instead of assuming a structuredContent.text field; forward an image with image(result.content[0]). Inspect complex nested/union schemas once with describeTool or describeNamespace instead of guessing; track IDs returned by create operations, not display names; verify the effect after batch scripts. A blocked, empty or partial script result means the batch did not apply—inspect actual sprite/file state before continuing. Never pass an argument whose description says it is ignored with another flag; after the first item of a large batch verify one result (dimensions, alpha, palette) before drawing the rest.",
    );
  if (has("bash") && (has("edit") || has("write")))
    lines.push(
      "Project files: prefer tracked edit/write over shell rewrites. Do not rewrite file timestamps to force reimport (use editor refresh); do not vendor compiled DLLs or switch a render pipeline without ask_user; install a matching package.",
    );
  if (has("project_pointers") && has("read"))
    lines.push(
      "Unknown code location: project_pointers, then read its range; start specific, broaden if needed. Known location: read directly.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      "Before changing code, state the original public contract (inputs, outputs, export/API shape, errors) and save observable acceptance checks with task_checklist when available; derive verification from user requirements/existing callers, never the new implementation; keep the contract unchanged.",
      "Before editing, read current affected ranges; keep existing user changes and unrelated code. Change with edit/write, not shell string replacement, heredocs or redirection; don't shell-probe files to re-derive text you already hold.",
      options.compact
        ? "Large files: read only changed ranges; after an edit re-read the exact affected range. If edit oldText misses, use a smaller unique fragment."
        : "Large files and retries: read only the ranges you will change; after an edit re-read the exact affected range. If edit oldText misses, re-read and retry with a smaller unique fragment.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Documentation: for README/comment examples execute the exact example and write the returned value; never copy the expected/test value or a percent claim the code does not produce; never present intended semantics as observed. Code/tests disagree: state the actual output and name the defect.",
      "Reported bug: reproduce it first. If the named test is absent but the code path exists, add a minimal regression test and fix the cause; don't ask the user to choose. Already-correct behavior proven by a check gets a verified no-op report without editing. If the prompt contradicts an existing test/contract, preserve it and report the conflict; never rewrite it to match a misread prompt. If the user explicitly fixed a test or contract, follow it, fix the code, and report conflicting docs; ask only when the instruction itself is ambiguous.",
      "Path containment (file servers, archives, uploads): a string prefix, `path.resolve` and `relative` alone do not follow links; a relative-only check is not containment. Reject `..`, absolute paths and sibling prefixes first; then call realpath/realpathSync on the root and targets that exist (including the requested target before reading) to stop symlink/junction escapes. Test a symlink/junction inside the root that points outside, a sibling-prefix path and a missing path. missing paths return a clean 404; never leave an async handler rejected; keep nested paths working.",
      "Ambiguity and conflicts: before changing documented behavior, check project-root instructions/design docs (AGENTS.md, DESIGN.md, README) and relevant tests. No concrete target/metric/scope ('make it faster', 'improve it', 'fix it' without symptom): ask one short question with 2–3 options before editing. Conflict with AGENTS.md/design/spec/test: ask which is authoritative unless the user explicitly fixed a test or contract; then follow it, fix the code and report conflicting docs; never rewrite the spec or test to match the request.",
      "Observable verification: check the task's observable (DOM output, window.__boardDiagnostics, rendered elements, exit codes), not only a self-written stub/internal log; keep diagnostic counters accurate when releasing resources.",
      "User-visible feature (flag, command, setting): update usage/help text and README in the same change.",
    );
  const search = [
    options.grepDeferred && has("tool_search")
      ? "Exact text: load grep with tool_search, then use it directly."
      : has("grep")
        ? "Exact text: grep."
        : has("tool_search") &&
          "Finding code: load grep with tool_search, or use project_pointers; never scan the user profile, temp or session stores for project code.",
    process.platform === "win32" && (has("powershell") || has("bash"))
      ? "Commands/listing: powershell (Get-ChildItem); bash is also PowerShell syntax on Windows. Prefer read/write tools for UTF-8 files. PowerShell 5.1 -Encoding UTF8 adds a BOM; JSON must be UTF-8 without BOM. Save shell text via [IO.File]::WriteAllText(path, text, [Text.UTF8Encoding]::new($false)), not Set-Content -Encoding UTF8 or redirection. Read UTF-8 via -Encoding UTF8; report garbled file content as garbled, never intended text."
      : has("bash") && "Commands/listing: bash.",
  ].filter(Boolean);
  if (search.length) lines.push(search.join(" "));
  if (has("bash") || has("powershell")) {
    if (process.platform === "win32")
      lines.push(
        "PowerShell exit status: never pipe build/check commands through Select-Object or Format-Table to shorten output; don't trust printed EXIT=... lines. Stderr progress can look like NativeCommandError with structured exit code 0; a non-zero exit code overrides printed success. Shell caps output; inspect structured exit status and fix/report failures.",
        "Inside Windows sandbox, PiWorkspace: is a virtual PowerShell drive. Remove-Item -LiteralPath/native commands need the full filesystem path, e.g. Join-Path $PWD.ProviderPath 'scratch.txt'; relative deletion can fail though writes work. This does not require host_access or wider permissions. Delete only intended workspace files.",
      );
    lines.push(
      "Local-only selects a loopback endpoint. Permissions: ask confirms changes, auto runs in Pi's workspace sandbox, full uses host permissions. Sandbox network is blocked; host_access:true requests explicit escalation. Never bypass a denied approval; after one, report the refusal and stop instead of asking again. On Windows all shell modes use PowerShell syntax. Unchanged infrastructure failure: use a different available tool, not rewritten commands in the same broken shell. If the Pi sandbox is unavailable, re-run with host_access:true; switching shell tools does not fix the sandbox. A network or DNS failure inside the sandbox is the sandbox itself; escalate with host_access instead of switching tools. Sandbox IPC limits test runners that spawn child processes. Run node tests as `node --test --test-isolation=none` with files or no arguments (not a bare directory); `npm test`/other runners need host_access:true.",
      "Credentials: use existing credential manager/provider login; never ask for raw tokens in chat or embed in commands/scripts; retrieve only inside the executing process; never print them.",
      "Time-box shell commands: pass a timeout (tests at most 120s, other checks at most 300s; an explicit timeout disables the 90 s no-output idle guard); diagnose no-output commands rather than rerun for minutes; reading files belongs to read, writes to edit/write.",
      "When reproducing a possible hang or missing response, add a fast bound first (AbortSignal.timeout(2000) or short explicit shell timeout), not the full timeout.",
      "Task names a specific failing test: run it first; unrelated pre-existing failures in other tests are baseline noise—report them, don't fix or rerun the whole suite.",
    );
  }
  if ((has("bash") || has("powershell")) && has("read") && (has("edit") || has("write")))
    lines.push(
      options.compact
        ? "Checks: targeted check between edits; full test/lint suites after a group of edits."
        : "Verification cost: quick targeted check between edits; full test and lint suites after a group of edits, not after every change.",
    );
  if (has("read"))
    lines.push(
      "inspection-only: don't create scratch files or change project files; list paths in output, then read existing files; don't guess missing README/package repeatedly.",
      options.compact
        ? "Unknown locations only: enumerate once excluding bin, obj, target, dist, build; then read entry points; supplied paths skip enumeration; obey restrictions/scope."
        : "Studying unknown-location projects: enumerate the tree once excluding generated/build output (bin, obj, target, dist, build); go structure→entry points (README, manifests, main files); don't re-list known structure. For supplied file paths, read directly and skip enumeration. Obey explicit restrictions on tools and shell commands; generic advice never expands scope.",
      options.compact
        ? "Project-study reports: verify conclusions against code/docs; cite files; separate delivery/legacy/data/build; state assumptions as assumptions; verify absences via targeted listing; read found README/docs before describing build checks."
        : "Project-study reports: verify conclusions against implementation/docs; cite supporting files; separate current delivery from legacy and data from build dirs; state assumptions as assumptions. Verify absences with a targeted listing before claiming a file does not exist; read found README/docs before describing build/check commands.",
    );
  if (has("tool_search"))
    lines.push(
      "Load inactive tools with tool_search first; don't re-search active tools or invent tools. Search-marked project skills load via tool_search.",
    );
  if (has("transcript_output"))
    lines.push(
      "Recover omitted saved output via transcript_output(id, offset), not another run; prefer concise results.",
    );
  if (has("task_checklist"))
    lines.push(
      'Multi-step: task_checklist with a few observable criteria and short stages; resume:true only for same task; at most 8 criteria; each one concrete observable check, not prose. Verified needs evidence set to the tool-call ID of a successful standalone check command after final edits or evidence "latest" (node --check <file> is valid; compound commands don\'t count); rejected: cite an eligible error ID; for a custom verification command add reason. Unprovable: not_applicable+reason or remove:true, never verified; check-text fix needs revised:true+reason+evidence. Never guess evidence IDs; copy exact call ID or use latest after a fresh standalone check. When a recovery message says the budget is exhausted, follow its no-op/ask_user instruction instead of repeating the blocked action. Build/typecheck/clean console is not runtime proof: for game/editor/UI run the real flow (play mode, browser, executable DOM/browser test e.g. Playwright/jsdom/node --test).',
    );
  if (has("project_verify"))
    lines.push(
      'Final verification: project_verify or a specific shell check. Named deliverables: project_verify {"check":"files"} with contains/format/schema/minBytes/maxBytes/absent/only; mark verified only with successful evidence; blocked/not_applicable need reasons; report unchecked work.',
    );
  if (has("project_notes"))
    lines.push(
      "project_notes: search missing setup facts; save only checked facts/explicit decisions with evidence; no secrets/routine chat; recheck old facts after project changes.",
    );
  lines.push(
    "Self-repair is bounded: after malformed/schema-invalid rejection, resend it once with corrected arguments; after a second rejection, change approach or report the blocker. If the harness stops the run (no progress, blocked tool, budget), the next message is final: state done/remaining" +
      (has("task_checklist") ? " (name the unfinished task_checklist criteria)" : "") +
      " and how to continue.",
  );
  if (has("project_docs"))
    lines.push(
      "project_docs reads the installed package's README and .d.ts symbols at the pinned version; check before using an unfamiliar API.",
    );
  if (has("delegate_research"))
    lines.push(
      "delegate_research: read-only subagent (read/grep/ls only) returns a focused report; one question per call; prefer direct reads for known locations.",
    );
  if (options.clarify)
    lines.push(
      "Clarify mode is on: before a non-trivial multi-step task, ask approach-changing questions in ONE short message (at most three), state proceeding assumptions, then start.",
    );
  if (options.tdd)
    lines.push(
      "TDD mode is on: for behavior changes, write the failing test first and run it to see the exact failure, then implement and show the same test passing (project_verify or a specific shell check); report the red and green evidence separately.",
    );
  return lines.join("\n");
}

export const localToolGuidanceExtension: ExtensionFactory = (pi) => {
  pi.registerFlag("clarify-first", {
    type: "boolean",
    default: false,
    description:
      "Ask up to three approach-changing questions before non-trivial tasks (local sessions)",
  });
  pi.registerFlag("tdd-first", {
    type: "boolean",
    default: false,
    description: "Write the failing test first for behavior changes (local sessions)",
  });
  pi.registerFlag("adaptive-thinking", {
    type: "boolean",
    default: false,
    description:
      "Automatically lower routine thinking and escalate after failures (general; off by default)",
  });
  // Byte-stable prompt caching: rebuild only when the active tool set, window profile
  // or opt-in behavior flags change; identical bytes preserve backend prefix caches.
  let lastKey: string | undefined;
  let lastGuidance = "";
  pi.on("before_agent_start", (event, ctx) => {
    if (!ctx.model) return;
    const allTools = pi.getAllTools();
    const active = pi.getActiveTools?.();
    const activeSet = active ? new Set(active) : undefined;
    const tools = allTools
      .filter((tool) => !activeSet || activeSet.has(tool.name) || tool.name === "task_checklist")
      .map((tool) => tool.name);
    const grepDeferred = allTools.find((tool) => tool.name === "grep")?.exposure === "deferred";
    const compact = isSmallContextWindow(ctx.model.contextWindow);
    const key = `${[...tools].sort().join("\n")}\u0000${pi.getFlag("clarify-first") === true ? 1 : 0}${pi.getFlag("tdd-first") === true ? 1 : 0}${compact ? 1 : 0}${grepDeferred ? 1 : 0}`;
    if (key !== lastKey) {
      lastKey = key;
      lastGuidance = buildLocalToolGuidance(tools, {
        clarify: pi.getFlag("clarify-first") === true,
        tdd: pi.getFlag("tdd-first") === true,
        compact,
        grepDeferred,
      });
    }
    if (lastGuidance)
      event.systemPromptOptions.appendSystemPrompt += `\nTool choice:\n${lastGuidance}`;
  });
};
