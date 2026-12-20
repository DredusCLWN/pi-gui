/** Dense guidance for bounded-window profiles; keeps every workflow rule in fewer bytes. */
export function buildCompactToolGuidance(
  tools: readonly string[],
  options: { clarify?: boolean; tdd?: boolean; grepDeferred?: boolean } = {},
): string {
  const has = (name: string) => tools.includes(name);
  const lines: string[] = [];
  if (has("computer_use"))
    lines.push(
      "computer_use controls one approved window (load via tool_search); no desktop/full-monitor targets; window list is discovery, not visual verification—inspect fresh frame; never bypass denied permissions via GUI.",
      "UI check: run exact launcher/entrypoint; inspect fresh frame or verify/finish visible condition before claiming appeared; exit 0/PID/Responding not proof; packaged needs assets; release window before another, observe after changes, wait for new turn if access stopped.",
    );
  if (tools.length)
    lines.push(
      "Tools: 1–2 plain progress sentences (user language) before first batch; update only on findings/next step; commentary alongside calls; claim success only after verification; direct answer for simple questions.",
      "Reports: verify against installed implementation; cite source/scope; observation≠inference; git log message filters only commit messages; shell diagnostics≠native exit codes. bytes≠lines; tests exist does not mean tests passed; counts only measured/read markers, never guessed formatting (minified JSON can be one line); supplied metadata reported≠measured; context estimates aren't upper bounds, configured capacity unknown; state unknowns. Each progress update needs a new finding and next concrete action. Answered questions: do not ask again; stay in scope.",
      "Session stability: keep model, active tools and system prompt fixed; load deferred tools once upfront.",
      "Repeated failures: after 2–3 identical tool/command errors stop repeating; change strategy, check contract/environment, or report blocker.",
      "State: re-read goal/readiness after changes; never claim verified from own summary; never mark verified while full verification is red; never weaken criteria or mask flakes—fix cause.",
      "Coverage: test loopback and non-loopback providers; include agent tool/time cost in optimization reports.",
    );
  if (tools.length > 1) lines.push("Parallel tool calls: batch independent calls in one message.");
  if (has("codemode") || has("bash") || has("powershell"))
    lines.push(
      "Contracts: verify real argument/result shape and OS limits; codemode nested calls use details.calls with JSON args; PowerShell 5.1 lacks .NET ArgumentList; nested pnpm cross-env failure: use declared script/node CLI; rebuild before visual tests.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Checkpoints: commit each logical stage separately; stage only that stage's files; minimal documented global config patches.",
    );
  if (has("codemode"))
    lines.push(
      "Codemode: 3+ dependent steps/loops/Promise.allSettled; 1–2 independent calls use parallel native calls; no task_checklist/goal_status inside codemode—call top-level for evidence; use injected tools/store/load/ALL_TOOLS and globals searchTools/describeTool/describeNamespace/image; never redeclare those names const/let/var; after failure inspect applied changes before retry.",
    );
  if (has("read"))
    lines.push(
      "Known paths: read(path,offset,limit), not shell reads; skip tree enumeration; preserve scope/restrictions; edit/write for changes, shell for checks.",
      "Answer only asked questions; check exact keys before claiming a manifest key absent; missing import/snippet alone doesn't prove compile failure (transforms/runtime may supply); report build unknown until check/version contract proves it.",
      "Before large unknown files use project_pointers/search; don't re-read returned ranges.",
      "inspection-only: no scratch/project files; list paths then read existing files; don't guess missing README/package files.",
      "Unknown locations: enumerate once excluding bin, obj, target, dist, build; then read entry points; supplied paths skip enumeration; obey explicit tool/shell restrictions.",
      "Project-study reports: verify conclusions against code/docs; cite files; separate delivery/legacy/data/build; state assumptions as assumptions; verify absences via targeted listing; read found README/docs before describing build checks.",
    );
  const hasMcpTools = tools.some((name) => name.startsWith("mcp__"));
  if (has("bash") && !hasMcpTools)
    lines.push(
      "MCP tools are mcp__<server>__<tool>; if needed but absent, ask user to add or enable server in Settings -> MCP; do not build an ad-hoc HTTP/JSON-RPC bridge or use undocumented endpoints.",
    );
  if (hasMcpTools && has("codemode"))
    lines.push(
      "MCP via codemode: CallToolResult content/structuredContent/isError; check isError each call; read content, never assume structuredContent.text; inspect complex schemas once with describeTool/describeNamespace; track IDs returned by create calls; blocked/empty/partial result means the batch did not apply—verify state/files; Never pass an argument whose description says it is ignored; verify one item of a large batch before rest.",
    );
  if (has("bash") && (has("edit") || has("write")))
    lines.push(
      "Project files: prefer tracked edit/write over shell rewrites; no timestamp rewrites to force reimport (use editor refresh); don't vendor compiled DLLs or switch render pipeline without ask_user; install matching package.",
    );
  if (has("project_pointers") && has("read"))
    lines.push(
      "Unknown code location: project_pointers then read its range; start specific, broaden if needed; known location: read directly.",
    );
  if (has("read") && (has("edit") || has("write")))
    lines.push(
      "Before code changes state original public contract (inputs, outputs, export/API shape, errors); save observable acceptance checks with task_checklist when available; derive verification from requirements/callers, not new implementation; keep contract unchanged.",
      "Before editing read affected ranges; keep existing user changes/unrelated code; change via edit/write, not shell string replacement/heredocs/redirection; don't shell-probe held text.",
      "Large files: read only changed ranges; after an edit re-read the exact affected range; if oldText misses, re-read and use a smaller unique fragment.",
    );
  if (has("edit") || has("write"))
    lines.push(
      "Documentation: execute exact README/comment examples and write returned value; never copy expected/test values or percent claims code doesn't produce; never present intended semantics as observed; code/tests disagree: state actual output and name defect.",
      "Reported bug: reproduce first; absent named test with existing code path: add minimal regression test and fix cause; already-correct behavior proven by check: verified no-op report without edit; conflicting prompt vs test/contract: preserve test and report conflict; never rewrite test to match misread prompt. User-fixed test/contract wins: follow it, fix code, report conflicting docs; ask only if instruction ambiguous.",
      "Path containment (servers/archives/uploads): reject `..`, absolute/sibling-prefix paths; prefixes, `path.resolve`/`relative` don't follow links; relative-only check isn't containment; realpath/realpathSync root and existing targets (requested target before reading) stop symlink/junction escapes; test outside-pointing symlink/junction inside root, sibling-prefix and missing path; clean 404; no rejected async handler; keep nested paths.",
      "Ambiguity: read AGENTS.md/DESIGN.md/README/tests before changing documented behavior; vague 'faster'/'improve'/'fix' request: ask one short question with 2–3 options before editing; conflict with docs/spec/test: ask authoritative source unless user explicitly fixed test/contract: follow it, fix code, report docs conflict; never rewrite designated test.",
      "Observable verification: check task observable (DOM output, window.__boardDiagnostics, rendered elements, exit codes), not just stub/internal log; keep diagnostic counters accurate when releasing resources.",
      "User-visible feature (flag/command/setting): update usage/help text and README in same change.",
    );
  if ((has("bash") || has("powershell")) && has("read") && (has("edit") || has("write")))
    lines.push(
      "Verification cost: targeted check between edits; full test/lint suites after a group of edits, not after every change.",
    );
  const search = [
    options.grepDeferred && has("tool_search")
      ? "Exact text: load grep with tool_search then use directly."
      : has("grep")
        ? "Exact text: grep."
        : has("tool_search") &&
          "Finding code: load grep with tool_search or use project_pointers; never scan user profile/temp/session stores for project code.",
    process.platform === "win32" && (has("powershell") || has("bash"))
      ? "Commands: powershell (Get-ChildItem); bash is PowerShell syntax, not WSL; prefer read/write tools for UTF-8; PowerShell 5.1 -Encoding UTF8 adds BOM; JSON must be UTF-8 without BOM; save shell text via [IO.File]::WriteAllText(path, text, [Text.UTF8Encoding]::new($false)), not Set-Content -Encoding UTF8/redirection; read UTF-8 with -Encoding UTF8; report garbled content as garbled, never intended text."
      : has("bash") && "Commands: bash.",
  ].filter(Boolean);
  if (search.length) lines.push(search.join(" "));
  if (has("bash") || has("powershell")) {
    if (process.platform === "win32")
      lines.push(
        "PowerShell exits: never pipe build/check output through Select-Object/Format-Table; don't trust printed EXIT=...; NativeCommandError with structured exit code 0 is stderr progress; non-zero exit code overrides printed success; inspect structured exit status.",
        "Windows sandbox: PiWorkspace: is a virtual drive; Remove-Item -LiteralPath/native commands need full filesystem path (Join-Path $PWD.ProviderPath 'x'); relative deletion can fail though writes work; does not require host_access or wider permissions; delete only intended workspace files.",
      );
    lines.push(
      "Local-only = loopback endpoint. Permissions: ask confirms changes, auto runs in Pi sandbox, full uses host permissions. Sandbox blocks network; host_access:true asks explicit escalation. Never bypass denied approval; report refusal and stop instead of asking again. Windows shells use PowerShell syntax. Unchanged infra failure: change available tool, not commands in same shell. Sandbox unavailable: re-run host_access:true; switching shell tools does not fix the sandbox. Network or DNS failure inside sandbox = sandbox; escalate host_access. Sandbox IPC limits test runners that spawn child processes. Run node tests as `node --test --test-isolation=none` with files/no args (not bare directory); `npm test`/other runners need host_access:true.",
      "Credentials: use existing manager/provider login; never ask raw tokens in chat or embed in commands/scripts; retrieve inside executing process; never print.",
      "Time-box shell commands: pass a timeout (tests at most 120s, other checks at most 300s; explicit timeout disables the 90 s no-output idle guard); diagnose no-output commands; reading files belongs to read, writes to edit/write.",
      "Hang/missing response reproduction: add fast bound first (AbortSignal.timeout(2000) or short explicit shell timeout).",
      "Named failing test: run it first; unrelated pre-existing failures are baseline noise—report, don't fix/rerun whole suite.",
    );
  }
  if (has("tool_search"))
    lines.push(
      "Load inactive tools with tool_search first; don't re-search active tools or invent tools; search-marked skills load via tool_search.",
    );
  if (has("transcript_output"))
    lines.push("Recover omitted output via transcript_output(id, offset), not another run.");
  if (has("task_checklist"))
    lines.push(
      'Multi-step: task_checklist with few observable criteria/short stages; resume:true only for same task; at most 8 criteria; one concrete observable check, not prose; verified needs tool-call ID of a successful standalone post-edit check or "latest" (node --check valid; compounds not); rejected: cite eligible error ID; custom check: add reason. Unprovable: not_applicable/remove with reason, never verified; build/typecheck/console isn\'t runtime proof—run real flow (play mode, browser, executable DOM/browser test e.g. Playwright/jsdom/node --test).',
    );
  if (has("project_verify"))
    lines.push(
      'Final verification: project_verify or specific shell check; named deliverables: project_verify {"check":"files"} (contains/format/schema/minBytes/maxBytes/absent/only); blocked/not_applicable need reasons; report unchecked work.',
    );
  if (has("project_notes"))
    lines.push(
      "project_notes: search setup facts; save checked facts/explicit decisions with evidence; no secrets/routine chat; recheck old facts after changes.",
    );
  lines.push(
    "Self-repair: one resend after malformed/schema-invalid rejection with corrections; second rejection: change approach/report blocker. If harness stops run (no progress/blocked/budget), next message is final: state done/remaining" +
      (has("task_checklist") ? " (name unfinished task_checklist criteria)" : "") +
      " and how to continue.",
  );
  if (has("project_docs"))
    lines.push("project_docs reads installed package README/.d.ts at pinned version.");
  if (has("delegate_research"))
    lines.push(
      "delegate_research: read-only subagent (read/grep/ls) returns focused report; one question/call.",
    );
  if (options.clarify)
    lines.push(
      "Clarify mode: for non-trivial tasks ask approach-changing questions in one short message (max 3), state assumptions, then start.",
    );
  if (options.tdd)
    lines.push(
      "TDD mode: behavior changes write failing test first, see exact failure, implement, show same test passing; report red/green evidence separately.",
    );
  return lines.join("\n");
}
