import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isSmallContextWindow } from "./context-policy.js";
import { isLoopbackModel } from "./local-only.js";

/** Short workflow hints. Parameter examples stay in tool descriptions loaded on demand. */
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
  const has = (name: string) => tools.includes(name);
  const lines: string[] = [];
  if (has("computer_use"))
    lines.push(
      "computer_use can inspect/control a selected application window when useful for the task; discover it with tool_search. Desktop and full-monitor targets are unavailable. A window list is discovery, not visual verification: inspect a fresh frame before claiming how the UI looks. Never bypass denied permissions via a GUI.",
    );
  if (has("computer_use"))
    lines.push(
      "Desktop/UI verification: run the user's exact launcher/entrypoint and inspect a fresh frame or call verify/finish on the visible condition before claiming the UI appeared. A build exit 0, PID or Responding=true is not visual proof; packaged output must contain its runtime assets. Release a selected window before starting another, observe after each UI change before input, and if access stopped, wait for a new user turn and retry verification instead of declaring success.",
    );
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Before tools, briefly state the next action in the user's language. Updates need a new finding and next step. Report completion only with verification."
        : "For work using tools, write a brief plain-text progress message in the user's language before the first tool batch: what you will check or change and why. Between batches, update only after a meaningful finding, failure or change of approach: what the results show and the next step. Use 1-2 short sentences, not internal reasoning or narration of every command. Keep commentary alongside tool calls in the normal run; do not wait until the final report. Claim success only after verification; simple questions need only a direct answer.",
    );
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Evidence: cite verified sources and scan scope; git log message filters check commit messages only; bytes are not lines; tests listed are not tests passed. Label estimates and unknowns. Context estimates are not upper bounds. Shell diagnostics are not native exit codes. Use latest answered requirements."
        : "Reports: verify technical claims against the installed version's implementation; cite the source and scan scope, and separate observation from inference. git log message filters check commit messages only, not file contents or full history. Shell warnings and parser errors are not native exit codes; report the structured exit status separately. Keep units distinct: bytes are not lines; tests exist does not mean tests passed. Report counts only from explicit measurements or read line markers, never from imagined formatting (minified JSON can be one line); label supplied metadata as reported, not independently measured. Context estimates are not an upper bound, and configured model capacity is not discovered from usage. State unknowns instead of inventing numbers or declaring a universal best. Each progress update needs a new finding and next concrete action, not another promise to investigate. When the user already answered the questions, do not ask for the same authorization again; continue within the agreed scope.",
    );
  if (tools.length > 1)
    lines.push(
      "Independent tool calls: when calls do not depend on each other's results, emit them together in one assistant message (parallel tool calls) instead of separate turns.",
    );
  if (tools.length > 0)
    lines.push(
      options.compact
        ? "Session stability: keep model, tool set and system prompt fixed within a task; load needed deferred tools once up front."
        : "Session stability: keep the model, active tool set and system prompt fixed during a task; load needed deferred tools once before substantive work instead of toggling tools mid-task so the prompt prefix stays cacheable.",
    );
  if (tools.length > 0) {
    lines.push(
      "Repeated failures: after 2–3 identical tool or command errors, stop repeating; change strategy, check the contract/environment, or report the concrete blocker.",
    );
    lines.push(
      "State: re-read actual goal/readiness state after the last change; never claim verified from your own summary, never mark criteria verified while full verification is red, and never weaken criteria or mask flakes instead of fixing the cause.",
    );
  }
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
      "Codemode: use it for 3+ dependent steps, loops or Promise.allSettled fan-out; for 1–2 independent calls prefer native parallel tool calls. Do not call task_checklist or goal_status inside a codemode script — call them as top-level tools so evidence and acceptance state are recorded directly. Use the injected bindings (tools, store, load, ALL_TOOLS, searchTools, describeTool, describeNamespace, image) directly; describeNamespace, searchTools, describeTool and ALL_TOOLS are globals, not members of tools (tools holds the tool callables); never redeclare those names with const/let/var. If a codemode script fails after changing files, inspect what was already applied instead of blindly rerunning it.",
    );
  if (has("read")) {
    lines.push(
      options.compact
        ? "Known paths: use read(path,offset,limit), not shell reads. Skip tree enumeration. Preserve scope and explicit tool restrictions. Change files with edit/write; shell is for checks/processing."
        : "Known file: use read with path, offset and limit, not Get-Content/cat through the shell. This preserves encoding and read-file tracking. When the whole file matters, read it in one call or a few large ranges, not 50-line pages; the read tool caps output itself. Use the shell for commands or processing. After a path error, list the actual parent once and use a returned path. A failed command is not evidence that the file or product is broken.",
    );
    if (!options.compact)
      lines.push(
        "Answer the requested questions only; omit unsupported extra defects. Negative claims about missing manifest keys require checking those exact keys. Do not infer compilation failure from a missing import or a snippet alone: transforms and runtime settings may supply it. Report build behavior as unknown until an actual check or a verified version-specific contract supports it.",
      );
    lines.push(
      "Before reading a large unknown file, use project_pointers/search to locate symbols; do not re-read ranges already returned in the same turn.",
    );
  }
  const hasMcpTools = tools.some((name) => name.startsWith("mcp__"));
  if (has("bash") && !hasMcpTools)
    lines.push(
      "External app integration: MCP tools appear as mcp__<server>__<tool>. When the task needs one and none is listed, ask the user to add or enable the server in Settings -> MCP; do not build an ad-hoc HTTP/JSON-RPC bridge or drive the app through undocumented endpoints.",
    );
  if (hasMcpTools && has("codemode"))
    lines.push(
      options.compact
        ? "MCP via codemode: results carry content/structuredContent/isError. Check isError after each call; read text from content, never assume structuredContent.text. Inspect complex schemas once with describeTool/describeNamespace; track IDs returned by create calls, not display names. A blocked/empty/partial result means the batch did not apply — verify actual state/files before continuing. Never pass an argument whose description says it is ignored with another flag, and verify one item of a large batch (dimensions/alpha/palette) before drawing the rest."
        : "MCP and codemode: MCP calls inside a codemode script return a CallToolResult with content, structuredContent and isError (images stay in content). Check isError after every call before continuing; read text from content blocks instead of assuming a structuredContent.text field, and forward an image explicitly with image(result.content[0]) when needed. Before a complex MCP tool call with nested or union arguments, inspect its schema once with describeTool or describeNamespace instead of guessing; track IDs returned by create operations rather than display names, and verify the effect after batch scripts. A blocked, empty or partial script result means the batch did not apply — inspect the actual sprite/file state before continuing instead of trusting only isError. Never pass an argument whose description says it is ignored with another flag, and after the first item of a large batch verify one result (dimensions, alpha, palette) before drawing all remaining items.",
    );
  if (has("bash") && (has("edit") || has("write")))
    lines.push(
      "Project files: prefer the tracked edit/write tools over shell rewrites. Do not rewrite file timestamps to force a reimport (use the editor's refresh), and do not vendor compiled DLLs or switch a render pipeline without ask_user; install a matching package instead.",
    );
  if (has("project_pointers") && has("read"))
    lines.push(
      "Unknown code location: project_pointers, then read the returned range. Start with a specific folder or symbol; broaden only when needed. Known location: read directly.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      "Before changing code, state the original public contract: exact inputs, outputs, export/API shape and error cases. Save observable acceptance checks with task_checklist when available. Derive verification from the user's requirement and existing callers, never from the implementation you just wrote; keep that contract unchanged. For example, a direct CommonJS function export must pass typeof require('./solution.cjs') === 'function', not a destructured import you invented.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      "Before editing existing files, read current affected ranges; preserve existing user changes and unrelated code. Make the change with edit or write, not shell string replacement, heredocs or redirection; do not probe files with shell commands to re-derive text you already hold.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      options.compact
        ? "Large files: read only changed ranges; after edit re-read exact range. If edit oldText misses, use a smaller unique fragment."
        : "Large files and retries: read only the ranges you will change; after an edit re-read the exact affected range instead of the whole file. If edit oldText does not match, re-read and retry with a smaller unique fragment.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Documentation: when a README or comment states a result or example, execute the exact example and write the returned value; never copy the expected/test value or a percent claim the code does not produce, and do not present intended semantics as observed behavior. If code and tests disagree, state the actual output and name the defect.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Reported bug: reproduce it first. If the named test is absent but the code path exists, create the minimal regression test and fix the cause; do not ask the user to choose. If the reported behavior is already correct and a check proves it, deliver a verified no-op report without editing. If the prompt contradicts an existing test or contract, preserve that test and report the conflict; never rewrite it to match a misread prompt.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Path containment (file servers, archives, uploads): a string prefix, `path.resolve` and `relative` alone do not follow links; a relative-only check is not containment. Reject `..`, absolute paths and sibling prefixes first; then call `realpath`/`realpathSync` on the root and on targets that exist (including the requested target before reading) to stop symlink/junction escapes. Test a symlink/junction inside the root that points outside, a sibling-prefix path and a missing path. Return a clean 404 for missing paths and never leave an async handler rejected; keep legitimate nested paths working.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      "Ambiguity and conflicts: before changing documented behavior, check project-root instructions and design/spec docs (AGENTS.md, DESIGN.md, README) and relevant tests. If the request has no concrete target, metric or scope (for example 'make it faster', 'improve it', or 'fix it' with no symptom), ask one short question with 2-3 options before editing. If it conflicts with AGENTS.md, a design/spec file, or a test, ask which source is authoritative; never rewrite the spec or test to match the request.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Observable verification: check the observable the task exposes (DOM output, project diagnostics counters such as window.__boardDiagnostics, rendered elements, exit codes), not only a self-written stub or internal log; keep diagnostic counters accurate when releasing resources.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "User-visible feature (flag, command, setting): update usage/help text and README in the same change.",
    );
  const search = [
    options.grepDeferred && has("tool_search")
      ? "Exact text: load grep with tool_search, then use it directly."
      : has("grep")
        ? "Exact text: grep."
        : has("tool_search") &&
          "Finding code: load grep with tool_search, or use project_pointers; do not search through shell pipelines and never scan the user profile, temp or session stores for project code.",
    process.platform === "win32" && (has("powershell") || has("bash"))
      ? "Commands/listing: powershell (Get-ChildItem); bash is also PowerShell syntax on Windows. Prefer read/write tools for UTF-8 files. Windows PowerShell 5.1 -Encoding UTF8 adds a BOM; JSON must be UTF-8 without BOM. When shell-generated output must be saved, use [IO.File]::WriteAllText(path, text, [Text.UTF8Encoding]::new($false)), not Set-Content -Encoding UTF8 or redirection. Read UTF-8 with -Encoding UTF8; report garbled file content as garbled, never as the intended text."
      : has("bash") && "Commands/listing: bash.",
  ].filter(Boolean);
  if (search.length) lines.push(search.join(" "));
  if (process.platform === "win32" && (has("bash") || has("powershell")))
    lines.push(
      "PowerShell exit status: do not pipe build/check commands through Select-Object or Format-Table to shorten output, and do not trust a printed EXIT=... line. Native stderr progress can appear as NativeCommandError even when the structured exit code is 0; a non-zero exit code overrides any printed success summary. The shell tool already caps output; inspect the structured exit status and fix or report failures.",
    );
  if (process.platform === "win32" && (has("bash") || has("powershell")))
    lines.push(
      "Inside the Windows sandbox, PiWorkspace: is a virtual PowerShell drive. For Remove-Item -LiteralPath and native file commands use the full filesystem path, e.g. Join-Path $PWD.ProviderPath 'scratch.txt'; relative deletion can fail even when writing works. This path correction does not require host_access or wider permissions. Only delete the intended workspace files.",
    );
  if (has("bash") || has("powershell"))
    lines.push(
      "Local-only selects a loopback model endpoint. Permissions are set by the user: ask confirms changes, auto runs inside Pi's workspace sandbox, full uses host permissions. Sandbox network is blocked; host_access:true requests explicit escalation. Never bypass a denied approval; after one, report the refusal and stop instead of asking again. On Windows all shell modes use PowerShell syntax. An unchanged infrastructure failure needs a different available tool, not rewritten commands in the same broken shell. If the result says the Pi sandbox is unavailable, re-run with host_access:true; switching shell tools does not fix the sandbox. A network or DNS failure inside the sandbox is the sandbox itself; escalate with host_access instead of switching tools. Sandbox IPC is limited: test runners that spawn child processes can hang there. Run node tests as `node --test --test-isolation=none` with test files or no arguments (not a bare directory such as test/); `npm test` and other runners need host_access:true.",
    );
  if (has("bash") || has("powershell"))
    lines.push(
      "Credentials: use the existing credential manager or provider login; do not ask for raw access tokens in chat or embed them in commands or project scripts. Retrieve credentials only inside the executing process and never print them.",
    );
  if (has("bash") || has("powershell"))
    lines.push(
      "Time-box shell commands: pass a timeout (tests at most 120s, other checks at most 300s; an explicit timeout also disables the 90 s no-output idle guard) and diagnose a command that produces no output instead of rerunning it for many minutes; reading files belongs to read, writes to edit/write.",
    );
  if (has("bash") || has("powershell"))
    lines.push(
      "When reproducing a possible hang or missing response, add a fast bound to the test/request first (AbortSignal.timeout(2000) or a short explicit shell timeout) instead of waiting through the full timeout.",
    );
  if (has("bash") || has("powershell"))
    lines.push(
      "For a task naming a specific failing test, run that test first; unrelated pre-existing failures in other tests are baseline noise—report them, do not fix them or rerun the whole suite.",
    );
  if ((has("bash") || has("powershell")) && has("read") && (has("edit") || has("write")))
    lines.push(
      options.compact
        ? "Checks: targeted check between edits; full test/lint suites after a group of edits."
        : "Verification cost: run a quick targeted check between edits; run full test and lint suites after a group of edits, not after every change.",
    );
  if (has("read"))
    lines.push(
      "For inspection-only requests, do not create scratch files or change project files. List paths in tool output, then read existing files; do not guess missing README/package files repeatedly.",
    );
  if (has("read"))
    lines.push(
      options.compact
        ? "Unknown locations only: enumerate once, excluding generated/build output, then read entry points. Supplied paths need no discovery; obey user restrictions."
        : "Studying a project with unknown locations: enumerate the tree once with generated and build output excluded (bin, obj, target, dist, build); go early from structure to known entry points (README, manifests, main files); do not re-list known structure. For supplied file paths, read directly and skip enumeration. Obey explicit restrictions on tools and shell commands; generic exploration advice never expands the user's scope.",
    );
  if (has("read"))
    lines.push(
      "In project-study reports, every key conclusion must be verified against implementation or docs: cite the supporting files, separate current delivery from legacy and data directories from build directories, and state assumptions as assumptions. Verify absences too: search with a targeted listing before claiming a file does not exist, and read found README/docs before describing build and check commands.",
    );
  if (has("tool_search"))
    lines.push(
      "Load inactive tools with tool_search before calling them; do not search again for active tools or invent tools. Project skills marked for search are also loaded with tool_search.",
    );
  if (has("transcript_output"))
    lines.push(
      "Recover omitted saved output with transcript_output using id and offset, not another command run. Prefer concise results; request details only when needed.",
    );
  if (has("task_checklist"))
    lines.push(
      'General question: answer directly. Small fix: edit and check. Multi-step task: task_checklist with a few observable criteria and short stages; resume:true only for the same task. Keep the checklist to at most 8 criteria (merge related checks); write each criterion\'s check as one concrete observable check, not prose. A criterion must be provable by a command or tool call; never add clarification, questions or user answers as criteria. An older criterion that no command can prove: mark not_applicable with a reason or remove it with remove:true, never verified. Correct an existing check text with revised:true, a reason and evidence from a successful check. Mark verified only with evidence set to the tool-call ID of a successful standalone check command, or use evidence "latest" (alias "last") to deterministically cite the latest eligible check after the last edit matching that criterion; run compound commands separately. A standalone syntax check such as node --check <file> is valid evidence after the last edit. If evidence is rejected, cite one of the eligible call IDs listed in the error; for a custom verification command add reason explaining what it verifies. When a recovery message says the budget is exhausted, follow its no-op or ask_user instruction instead of repeating the blocked action. A build, typecheck or clean editor console is not runtime proof: for a game, editor or UI criterion, run the real flow (play mode, console after play, browser, or an executable DOM/browser test such as Playwright/jsdom/node --test) and cite that check before marking it verified.',
    );
  if (has("project_verify"))
    lines.push(
      `After final edits, verify with project_verify${has("bash") ? " or a specific shell check" : ""}. For deliverable files named by the request (paths, format, schema, absent/extra files), use project_verify {"check":"files"} with contains/format/schema/minBytes/maxBytes/absent/only. Mark verified only with successful evidence; blocked/not_applicable need reasons. Report unchecked work.`,
    );
  if (has("project_notes"))
    lines.push(
      "project_notes: query missing setup facts; save only checked facts or explicit decisions, with evidence. No secrets or routine chat. Recheck old facts after project changes.",
    );
  lines.push(
    "Self-repair is bounded: if a tool call is rejected as malformed or schema-invalid, resend it once with corrected arguments; after a second rejection, change approach or report the blocker. When the harness stops your run (no progress, blocked tool, budget), the next message is final: state what is done, what remains" +
      (has("task_checklist") ? " (name the unfinished task_checklist criteria)" : "") +
      ", and how the user should continue.",
  );
  if (has("project_docs"))
    lines.push(
      "A library API recalled from memory is a guess: project_docs reads the installed package's README and .d.ts symbols at the pinned version; check it before writing code against unfamiliar APIs.",
    );
  if (has("delegate_research"))
    lines.push(
      "delegate_research runs a read-only subagent (read/grep/ls only) and returns its report: delegate one focused question per call and use the report as evidence; it is slow, so prefer direct reads for known locations.",
    );
  if (options.clarify)
    lines.push(
      "Clarify mode is on: before a non-trivial multi-step task, ask the questions that change the approach in ONE short message (at most three), state the assumptions you will proceed on, then start.",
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
  // Byte-stable prompt caching (future-ideas #3): the appended block depends only
  // on the active tool set, context-window profile and opt-in behavior flags, so rebuild it solely
  // when those change and keep the appended bytes identical across turns to
  // preserve the backend's prompt-prefix cache.
  let lastKey: string | undefined;
  let lastGuidance = "";
  pi.on("before_agent_start", (event, ctx) => {
    if (!ctx.model) return;
    const allTools = pi.getAllTools();
    const tools = allTools.map((tool) => tool.name);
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
