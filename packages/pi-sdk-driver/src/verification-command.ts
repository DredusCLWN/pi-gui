/**
 * Blank quoted literals and comments while preserving string length and newlines.
 * Shell guards must ignore `;`, `&`, `|` and escape characters inside arguments such as
 * `--test-name-pattern="a|b"` or an inline `node -e` script.
 */
export function stripShellQuotedText(command: string): string {
  const out: string[] = [];
  let quote: "'" | '"' | undefined;
  const blank = (start: number, end: number) => {
    for (let index = start; index < end; index += 1) {
      const char = command[index] ?? "";
      out.push(char === "\n" || char === "\r" ? char : " ");
    }
  };
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index]!;
    if (quote === "'") {
      if (char === "'") {
        if (command[index + 1] === "'") {
          out.push("  ");
          index += 1;
          continue;
        }
        quote = undefined;
        out.push(" ");
        continue;
      }
      out.push(char === "\n" || char === "\r" ? char : " ");
      continue;
    }
    if (quote === '"') {
      if (char === "`") {
        if (index + 1 < command.length) {
          out.push("  ");
          index += 1;
        } else out.push(" ");
        continue;
      }
      if (char === "\\" && command[index + 1] === '"') {
        out.push("  ");
        index += 1;
        continue;
      }
      if (char === '"') {
        if (command[index + 1] === '"') {
          out.push("  ");
          index += 1;
          continue;
        }
        quote = undefined;
        out.push(" ");
        continue;
      }
      out.push(char === "\n" || char === "\r" ? char : " ");
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      out.push(" ");
      continue;
    }
    if (char === "<" && command[index + 1] === "#") {
      const end = command.indexOf("#>", index + 2);
      const stop = end < 0 ? command.length : end + 2;
      blank(index, stop);
      index = stop - 1;
      continue;
    }
    if (char === "#") {
      let stop = index;
      while (stop < command.length && command[stop] !== "\n" && command[stop] !== "\r") stop += 1;
      blank(index, stop);
      index = stop - 1;
      continue;
    }
    out.push(char);
  }
  return out.join("");
}

/**
 * Strip one trailing diagnostic exit-code print from a standalone check.
 * Models commonly append `; "EXIT=$LASTEXITCODE"` (or Write-Output/echo variants) to
 * display the shell status. The shell wrapper already propagates the real exit code, so
 * this read-only report does not turn the check into a compound command; anything else
 * after the runner (pipes, mutations, extra commands) remains rejected.
 */
const EXIT_REPORT_TAIL =
  /^\s*(?:(?:echo|Write-Output|Write-Host)\s+)?["']?(?:[A-Za-z0-9]+_)?(?:EXIT|STATUS)=\$(?:LASTEXITCODE|\?)["']?\s*$/i;

export function withoutExitReportTail(command: string): string {
  const separator = stripShellQuotedText(command).lastIndexOf(";");
  if (separator < 0 || !EXIT_REPORT_TAIL.test(command.slice(separator + 1))) return command;
  return command.slice(0, separator).trimEnd();
}

/** Split a shell command on unquoted statement/operator boundaries. */
function shellSegments(command: string): string[] {
  const masked = stripShellQuotedText(command);
  const segments: string[] = [];
  let start = 0;
  for (let index = 0; index < masked.length; index += 1) {
    if (/[;&|\r\n]/.test(masked[index]!)) {
      segments.push(command.slice(start, index));
      start = index + 1;
    }
  }
  segments.push(command.slice(start));
  return segments;
}

/** Commands whose exit status is a verification result, not a source change. */
export const CHECK_COMMAND =
  /^(?:cargo\s+(?:check|test|build|clippy|fmt\s+--check)|node(?:\.exe)?\s+--test\b|node(?:\.exe)?\s+(?:--check|-c)\b|(?:npm|pnpm|yarn|bun)(?:\.cmd)?(?:\s+(?:--filter|--dir|-C)\s+\S+)*\s+(?:run\s+)?(?:test[\w:-]*|build|typecheck|lint|check)|(?:npm|pnpm|yarn|bun)(?:\.cmd)?(?:\s+(?:--filter|--dir|-C)\s+\S+)*\s+exec\s+(?:playwright\s+test|vitest|jest)\b|(?:npx\s+)?(?:playwright\s+test|vitest|jest)\b|go\s+(?:test|build|vet)\b|pytest|python(?:3|\.exe)?\s+-m\s+(?:pytest|compileall)|dotnet\s+(?:test|build)|(?:npx\s+)?tsc\s+(?:-p\s+\S+\s+)?--noEmit\b|(?:npx\s+)?eslint\b|(?:npx\s+)?prettier\s+--check\b|mypy\b|ruff\s+check\b|swift\s+test\b|flutter\s+test\b|deno\s+(?:test|check)\b|gradle\w*\s+(?:test|check)\b|mvn\w*\s+(?:test|verify)\b|git\s+diff\s+--check)\b/i;

/**
 * Tests stop earlier than other commands: a hung test must leave budget to fix what it
 * found (R8 T12: one unbounded request in a red test used the whole default deadline).
 */
export const TEST_COMMAND_TIMEOUT_SECONDS = 120;

const TEST_RUNNER_START =
  /^(?:node(?:\.exe)?\s+(?:--test\b|["']?(?:[^"'\s]*[._/-])?(?:test|spec)[^"'\s]*\.[cm]?js\b)|(?:npx\s+)?(?:playwright\s+test|vitest|jest)\b|(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?test[\w:-]*\b|(?:cargo|go|dotnet)\s+test\b|pytest\b)/i;

/** True when any segment of a compound command starts a test runner. */
export function runsTestCommand(command: string): boolean {
  return shellSegments(command).some((part) => TEST_RUNNER_START.test(part.trim()));
}

/**
 * A formatter or linter run that rewrites files is a source change, not evidence that the tree
 * passes. `--check` and plain lint runs stay valid.
 */
const MUTATING_FLAG = /(?:^|\s)(?:--fix|--fix-dry-run|--write|--write-only|--in-place)(?:\s|=|$)/i;

/** PowerShell build/package/check scripts whose nonzero exit is verification evidence. */
export function isBuildOrVerificationScript(command: string): boolean {
  return (
    /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n;&|]*(?:build|package|release|verify|check|test|start|launch)[^\s;&|"']*\.(?:ps1|bat|cmd)\b/i.test(
      command,
    ) ||
    /(?:^|[;&\r\n]\s*)(?:&\s*)?["']?(?:[A-Za-z]:)?[^"'\r\n;&|]*[\\/][^"'\r\n;&|]*(?:build|package|release|verify|check|test|start|launch)[^"'\r\n;&|]*\.(?:ps1|bat|cmd)\b/i.test(
      command,
    )
  );
}

const NO_OP_COMMAND =
  /^(?:true|:|exit\s+0|cmd(?:\.exe)?\s+\/c\s+exit\s+0|node(?:\.exe)?\s+-e\s+["']process\.exit\(0\)["']|(?:powershell|pwsh)(?:\.exe)?\s+.*\bexit\s+0["']?)$/i;

/** A leading directory change is not part of the check itself. */
function withoutWorkingDirectory(command: string): string {
  return command.replace(
    /^\s*(?:cd|Set-Location|Push-Location)\s+(?:"[^"]*"|'[^']*'|[^;&|]+?)\s*;\s*/i,
    "",
  );
}

/** The check text without a leading cwd change, with whitespace collapsed for comparisons. */
export function normalizedVerificationCommand(command: string): string {
  return withoutExitReportTail(withoutWorkingDirectory(command.trim())).replace(/\s+/g, " ");
}

/** A standalone command that can be cited as evidence: no chaining or shell syntax. */
export function isVerificationCommand(command: string): boolean {
  const standalone = withoutExitReportTail(withoutWorkingDirectory(command.trim())).replace(
    /\s+2>&1$/,
    "",
  );
  const syntax = stripShellQuotedText(standalone);
  return Boolean(
    standalone &&
    !/[;&|`\r\n]/.test(syntax) &&
    !standalone.includes("$") &&
    !/(?:^|\s)--(?:help|version)(?:\s|$)/.test(standalone) &&
    !MUTATING_FLAG.test(standalone) &&
    !NO_OP_COMMAND.test(standalone) &&
    CHECK_COMMAND.test(standalone),
  );
}

/** True when any segment of a compound command is a whitelisted check. */
export function runsVerificationCommand(command: string): boolean {
  return shellSegments(command).some((part) => isVerificationCommand(part));
}

/** A whitelisted check, or any standalone custom command explained by a reason. */
export function checkCommand(command: string, reason?: string): boolean {
  const standalone = withoutExitReportTail(withoutWorkingDirectory(command.trim())).replace(
    /\s+2>&1$/,
    "",
  );
  const syntax = stripShellQuotedText(standalone);
  if (
    !standalone ||
    /[;&|`\r\n]/.test(syntax) ||
    standalone.includes("$") ||
    /(?:^|\s)--(?:help|version)(?:\s|$)/.test(standalone) ||
    MUTATING_FLAG.test(standalone) ||
    NO_OP_COMMAND.test(standalone)
  )
    return false;
  if (CHECK_COMMAND.test(standalone)) return true;
  return (
    Boolean(reason?.trim()) &&
    !/^(?:echo|printf|Write-Output|pwd|ls|cat|Get-Content|git\s+(?:status|log|show))\b/i.test(
      standalone,
    )
  );
}

const CUSTOM_NODE_CHECK = /^node(?:\.exe)?\s+(?:(?:-e|--eval)\b|[\w./\\-]+\.(?:[cm]?js|ts)\b)/i;

/**
 * A standalone custom Node execution (a script or inline evaluation), not a built-in
 * node --test/--check runner. Callers require confirmed workspace-unchanged details before
 * accepting it without a criterion reason; it can assert behavior but must not mutate source.
 */
export function isCustomNodeCheck(command: string): boolean {
  return (
    CUSTOM_NODE_CHECK.test(command.trim()) &&
    checkCommand(command, "custom node check") &&
    !checkCommand(command)
  );
}
