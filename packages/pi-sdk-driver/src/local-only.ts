import type { DefaultResourceLoader, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { toolConfirmedSourceChange } from "./tool-result-freshness.js";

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

export const limitRepeatedLocalTools: ExtensionFactory = (pi) => {
  const calls = new Map<string, number>();
  let stalledResults = 0;
  const seenResults = new Set<string>();
  const failures = new Map<string, { count: number; infrastructure: boolean; tool: string }>();
  const blockedFailures = new Map<string, number>();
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
    stalledResults = 0;
    repeatedReads = 0;
    readHistory = "";
    seenResults.clear();
    failures.clear();
    blockedFailures.clear();
  });
  pi.on("tool_result", (event) => {
    if (!event.isError) {
      for (const [key, failure] of failures)
        if (
          failure.tool === event.toolName ||
          (["write", "edit"].includes(event.toolName) && !failure.infrastructure)
        ) {
          failures.delete(key);
          blockedFailures.delete(failure.tool);
        }
      blockedFailures.delete(event.toolName);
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
      const key = `${event.toolName}:${
        kind === "distinct" ? createHash("sha256").update(text).digest("hex") : kind
      }`;
      const prior = failures.get(key);
      failures.set(key, { count: (prior?.count ?? 0) + 1, infrastructure, tool: event.toolName });
      if (failures.size > 128) failures.delete(failures.keys().next().value!);
    }
    if (["edit", "write"].includes(event.toolName) && !event.isError) calls.clear();
    const details = event.details as
      { piGuiWorkspace?: { changed?: boolean; fingerprint?: string } } | undefined;
    const state = details?.piGuiWorkspace;
    const confirmedChange = toolConfirmedSourceChange(event.details);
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
    if (
      [...failures.values()].some(
        (failure) => failure.tool === event.toolName && failure.count >= 3,
      )
    ) {
      const attempts = (blockedFailures.get(event.toolName) ?? 0) + 1;
      blockedFailures.set(event.toolName, attempts);
      if (attempts >= 3) {
        ctx.ui?.notify(
          "Repeated attempts to use a failed tool stopped the run. Use another available tool or resolve the backend before continuing.",
          "warning",
        );
        ctx.abort?.();
      }
      return {
        block: true,
        ...(attempts >= 3 ? { terminate: true } : {}),
        reason:
          "The same tool failure occurred three times. This tool is blocked for this run; changing command text does not repair its backend. Use another available tool or report the blocker. Repeated attempts to use the blocked tool stop the run.",
      };
    }
    if (stalledResults >= 20) {
      ctx.ui?.notify(
        "No observable progress across 20 tool results. The run was stopped; unfinished task criteria remain available.",
        "warning",
      );
      ctx.abort?.();
      return {
        block: true,
        terminate: true,
        reason:
          "No observable progress across 20 results. The next message is final: report current evidence and list the unfinished task criteria explicitly, then wait for the user to continue.",
      };
    }
    if (repeatedReads >= 25) {
      ctx.ui?.notify(
        "25 reads in a row re-delivered already seen content. The run was stopped; report progress honestly.",
        "warning",
      );
      ctx.abort?.();
      return {
        block: true,
        terminate: true,
        reason:
          "Many consecutive reads re-delivered already seen content without progress. The next message is final: state what is done, list the unfinished task criteria explicitly, and wait for the user to continue.",
      };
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
    if (count > 3) {
      return {
        block: true,
        reason:
          "Identical tool call already attempted three times this turn. Use its previous result or try a different approach.",
      };
    }
  });
};
