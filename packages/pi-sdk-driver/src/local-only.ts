import type { DefaultResourceLoader, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { toolConfirmedSourceChange } from "./tool-result-freshness.js";
import { RecoveryTracker } from "./recovery-state.js";
import { runsVerificationCommand } from "./verification-command.js";

export function isLocalOnly(): boolean {
  return process.env.PI_GUI_LOCAL_ONLY === "1";
}

export function isLoopbackModel(model: { readonly baseUrl: string }): boolean {
  try {
    const url = new URL(model.baseUrl);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Stable classes for repeated shell failures. The text differs per line/column/command but the
 * cause does not, so the three-strike guard must count by kind, not by exact message.
 */
export function shellFailureClass(text: string, infrastructure: boolean): string {
  if (infrastructure) return "infrastructure";
  if (
    /Не удается найти параметр|A parameter cannot be found|ParameterBindingException|parameter.*cannot be found/i.test(
      text,
    )
  )
    return "unknown-parameter";
  if (
    /ParserError|TerminatorExpectedAtEndOfString|Missing closing|Unexpected token|В выражении.*отсутствует|отсутствует закрывающ|непредвиденный токен/i.test(
      text,
    )
  )
    return "parse";
  if (
    /Не удается найти путь|Cannot find (?:path|drive)|does not exist|No such file|Путь .* не существует/i.test(
      text,
    )
  )
    return "missing-path";
  if (
    /is not a valid regular expression|Недопустимая обратная косая|регулярным выражением/i.test(
      text,
    )
  )
    return "regex";
  if (
    /not recognized as the name of a cmdlet|не является именем командлета|CommandNotFoundException/i.test(
      text,
    )
  )
    return "unknown-command";
  return "distinct";
}

export function assertLocalModel(model: { readonly baseUrl: string } | undefined): void {
  if (isLocalOnly() && model && !isLoopbackModel(model)) {
    throw new Error(
      "Local-only mode requires a model hosted on this computer. Select a local model.",
    );
  }
}

type ResourceOptions = NonNullable<ConstructorParameters<typeof DefaultResourceLoader>[0]>;

export function localResourceOptions(): Partial<ResourceOptions> {
  if (!isLocalOnly()) return {};
  return {
    noExtensions: true,
    skillsOverride: (base) => ({
      ...base,
      skills: base.skills.map((skill) => ({ ...skill, disableModelInvocation: true })),
    }),
  };
}

/** A pipe after a test runner hides its exit code: the pipeline itself succeeds. */
function masksTestExit(command: string): boolean {
  if (!/\|/.test(command)) return false;
  return (
    /\b(?:playwright\s+test|vitest|jest|node\s+--test)\b|\b(?:pnpm|npm|yarn|bun)\b[^\n;&]*\btest\b/i.test(
      command,
    )
  );
}

function isBuildCommand(command: string): boolean {
  return (
    /\b(?:pnpm|npm|yarn|bun)\b[^\n;&|]*\bbuild\b|\btsc\b|\bcargo\s+build\b|\bdotnet\s+build\b/i.test(
      command,
    )
  );
}

/** Shell intents that must not cycle without a code change. */
function shellIntents(command: string): string[] {
  const intents: string[] = [];
  // Only creating a stash is capped: popping the existing one must stay available so
  // the guard cannot strand the user's working tree changes.
  if (
    /\bgit\s+stash(?:\s+(?:push|save))?\b(?!\s+(?:pop|apply|list|show|drop|branch|create|store|export|import))/i.test(
      command,
    )
  )
    intents.push("git stash push");
  if (
    /\b(?:pnpm|npm|yarn|bun)\b[^\n;&|]*\b(?:test|typecheck|lint)\b|\bplaywright\s+test\b|\bvitest\b|\bjest\b|\bnode\s+--test\b/i.test(
      command,
    )
  )
    intents.push("verification run");
  return intents;
}

export function createLocalToolGuards(recovery: RecoveryTracker): ExtensionFactory {
  return (pi) => {
    recovery.attach(pi);
    const calls = new Map<string, number>();
    const intents = new Map<string, number>();
    let stalledResults = 0;
  const seenResults = new Set<string>();
  const failures = new Map<string, { count: number; infrastructure: boolean; tool: string }>();
  // R10 live finding: 160 successful read-only calls in one turn (unique
  // commands, windows of the same file) dither without tripping the stall or
  // identical-call guards. Count consecutive successful read results whose
  // content is contained in the already-seen output history — re-reading what
  // this turn has already delivered — while genuinely new content resets it.
  const READ_FAMILY = new Set([
    "bash",
    "powershell",
    "read",
    "grep",
    "find",
    "ls",
    "project_pointers",
  ]);
  let repeatedReads = 0;
  let readHistory = "";
  pi.on("before_agent_start", () => {
    calls.clear();
    intents.clear();
    stalledResults = 0;
    repeatedReads = 0;
    readHistory = "";
    seenResults.clear();
    failures.clear();
  });
  pi.on("tool_result", (event, ctx) => {
    let syntax: string | undefined;
    if (!event.isError) {
      for (const [key, failure] of failures)
        if (
          failure.tool === event.toolName ||
          (["write", "edit"].includes(event.toolName) && !failure.infrastructure)
        )
          failures.delete(key);
    } else if (["bash", "powershell", "project_verify"].includes(event.toolName)) {
      const text = event.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n")
        .slice(0, 4000);
      // A path/read success is not evidence that a failed shell backend recovered.
      const clean = text.replace(/[\x00-\x1f]/g, "");
      const infrastructure =
        /wsl\.exe|no installed distributions|sandbox (?:is unavailable|could not start)|spawn .*ENOENT/i.test(
          clean,
        );
      const kind = shellFailureClass(clean, infrastructure);
      syntax = kind;
      const key = `${event.toolName}:${
        kind === "distinct" ? createHash("sha256").update(text).digest("hex") : kind
      }`;
      const prior = failures.get(key);
      failures.set(key, { count: (prior?.count ?? 0) + 1, infrastructure, tool: event.toolName });
      if (failures.size > 128) failures.delete(failures.keys().next().value!);
    }
    const input = event.input as { command?: unknown } | undefined;
    const command = typeof input?.command === "string" ? String(input.command) : "";
    const build =
      !event.isError &&
      ["bash", "powershell"].includes(event.toolName) &&
      isBuildCommand(command);
    const verificationRan =
      !event.isError &&
      ["bash", "powershell"].includes(event.toolName) &&
      runsVerificationCommand(command);
    // A successful build or check is progress; only repeated failing checks spend
    // the verification retry budget.
    if (build || verificationRan) intents.delete("verification run");
    if (["edit", "write"].includes(event.toolName) && !event.isError) {
      calls.clear();
      intents.clear();
    }
    const details = event.details as
      { piGuiWorkspace?: { changed?: boolean; fingerprint?: string } } | undefined;
    const state = details?.piGuiWorkspace;
    const confirmedChange = toolConfirmedSourceChange(event.details);
    const progress =
      !event.isError &&
      (["edit", "write"].includes(event.toolName) || confirmedChange || build);
    recovery.result(ctx as never, event, { progress, ...(syntax ? { syntax } : {}) });
    // Mutations start a fresh content history; successful read-family results
    // either repeat known content (dither) or extend the history (research).
    if (confirmedChange || (["edit", "write"].includes(event.toolName) && !event.isError)) {
      repeatedReads = 0;
      readHistory = "";
    } else if (!event.isError && READ_FAMILY.has(event.toolName)) {
      const text = event.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n")
        .replace(/\s+/g, " ")
        .trim();
      if (text.length >= 40) {
        if (readHistory.includes(text)) repeatedReads += 1;
        else {
          repeatedReads = 0;
          readHistory = `${readHistory}\n${text}`.slice(-16000);
        }
      }
    }
    const signature =
      confirmedChange && state?.fingerprint
        ? `source:${state.fingerprint}`
        : createHash("sha256")
            .update(
              `${event.toolName}:${event.isError}:${JSON.stringify(event.content ?? []).slice(0, 4000)}`,
            )
            .digest("hex");
    if (event.isError || seenResults.has(signature)) stalledResults++;
    else {
      stalledResults = 0;
      seenResults.add(signature);
    }
    if (seenResults.size > 128) seenResults.delete(seenResults.values().next().value!);
  });
  pi.on("tool_call", (event, ctx) => {
    // Every guard returns through deny(): one counter, one threshold, one terminate.
    // The turn continues after a block so the model can try a different action.
    const deny = (reason: string) => {
      const verdict = recovery.block(
        ctx,
        reason,
        typeof event.toolCallId === "string" ? event.toolCallId : undefined,
      );
      const terminate = verdict.terminate;
      const text =
        verdict.needsUser && !terminate
          ? `${reason} Recovery budget exhausted: call ask_user with the blocker and 2-3 concrete options; the same action stays blocked.`
          : reason;
      if (terminate && verdict.counted)
        ctx.ui?.notify(
          "Recovery budget exhausted. Report the blocker instead of retrying; the next message should be a decision.",
          "warning",
        );
      return {
        block: true,
        ...(terminate ? { terminate: true } : {}),
        reason: terminate
          ? `${text} Recovery stopped after repeated blocked actions: state what you learned and wait for the user's decision.`
          : text,
      };
    };
    if (
      [...failures.values()].some(
        (failure) => failure.tool === event.toolName && failure.count >= 3,
      )
    )
      return deny(
        "The same tool failure occurred three times. This tool is blocked for this run; changing command text does not repair its backend. Use another available tool or report the blocker.",
      );
    if (stalledResults >= 20)
      return deny(
        "No observable progress across 20 results. Report current evidence and list the unfinished task criteria explicitly, then wait for the user to continue.",
      );
    if (repeatedReads >= 25)
      return deny(
        "Many consecutive reads re-delivered already seen content without progress. State what is done, list the unfinished task criteria explicitly, and wait for the user to continue.",
      );
    // Stash/test cycles: the model can alternate two successful commands (stash push/pop,
    // rerun the same failing spec) while every individual call looks new. Cap the intent,
    // not the exact text, and reset it only after a real edit.
    if (event.toolName === "bash" || event.toolName === "powershell") {
      const command =
        typeof (event.input as { command?: unknown }).command === "string"
          ? String((event.input as { command: string }).command)
          : "";
      if (masksTestExit(command))
        return deny(
          "A pipe after a test command hides its exit code: the pipeline reports success even when the spec fails. Rerun the same test without `|` (the shell tool already caps output; use transcript_output for the full log), then fix the failure or report it as pre-existing.",
        );
      for (const intent of shellIntents(command)) {
        const count = (intents.get(intent) ?? 0) + 1;
        intents.set(intent, count);
        const limit = intent === "git stash push" ? 2 : 3;
        if (count <= limit) continue;
        return deny(
          intent === "git stash push"
            ? `Creating stashes has been used ${count} times this turn without a successful code change. Stop stashing: pop the existing stash if you need those files, read the test failure, then fix the code or report it as pre-existing. A successful edit resets this limit.`
            : `This verification was run ${count} times this turn without a successful code change. Use the last failure output: fix the code or report the blocker instead of rerunning it unchanged. A successful edit resets this limit.`,
        );
      }
    }
    // Writes and patches may deliberately be retried after an intervening change.
    if (
      ![
        "bash",
        "powershell",
        "read",
        "grep",
        "find",
        "ls",
        "project_pointers",
        "project_verify",
      ].includes(event.toolName)
    )
      return;
    const key = JSON.stringify([event.toolName, event.input]);
    const count = (calls.get(key) ?? 0) + 1;
    calls.set(key, count);
    if (calls.size > 128) calls.delete(calls.keys().next().value!);
    if (count > 3)
      return deny(
        "Identical tool call already attempted three times this turn. Use its previous result or try a different approach.",
      );
  });
  };
}

/** Test/default entry point: each invocation gets its own tracker. */
export const limitRepeatedLocalTools: ExtensionFactory = (pi) =>
  createLocalToolGuards(new RecoveryTracker())(pi);
