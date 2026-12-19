/** Commands whose exit status is a verification result, not a source change. */
export const CHECK_COMMAND =
  /^(?:cargo\s+(?:check|test|build|clippy|fmt\s+--check)|node(?:\.exe)?\s+--test\b|(?:npm|pnpm|yarn|bun)(?:\.cmd)?(?:\s+(?:--filter|--dir|-C)\s+\S+)*\s+(?:run\s+)?(?:test[\w:-]*|build|typecheck|lint|check)|(?:npm|pnpm|yarn|bun)(?:\.cmd)?(?:\s+(?:--filter|--dir|-C)\s+\S+)*\s+exec\s+(?:playwright\s+test|vitest|jest)\b|(?:npx\s+)?(?:playwright\s+test|vitest|jest)\b|go\s+(?:test|build|vet)\b|pytest|python(?:3|\.exe)?\s+-m\s+(?:pytest|compileall)|dotnet\s+(?:test|build)|(?:npx\s+)?tsc\s+(?:-p\s+\S+\s+)?--noEmit\b|(?:npx\s+)?eslint\b|(?:npx\s+)?prettier\s+--check\b|mypy\b|ruff\s+check\b|swift\s+test\b|flutter\s+test\b|deno\s+(?:test|check)\b|gradle\w*\s+(?:test|check)\b|mvn\w*\s+(?:test|verify)\b|git\s+diff\s+--check)\b/i;

/**
 * Tests stop earlier than other commands: a hung test must leave budget to fix what it
 * found (R8 T12: one unbounded request in a red test used the whole default deadline).
 */
export const TEST_COMMAND_TIMEOUT_SECONDS = 120;

const TEST_RUNNER_START =
  /^(?:node(?:\.exe)?\s+--test\b|(?:npx\s+)?(?:playwright\s+test|vitest|jest)\b|(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?test[\w:-]*\b|(?:cargo|go|dotnet)\s+test\b|pytest\b)/i;

/** True when any segment of a compound command starts a test runner. */
export function runsTestCommand(command: string): boolean {
  return command.split(/[;&|\r\n]+/).some((part) => TEST_RUNNER_START.test(part.trim()));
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
  return withoutWorkingDirectory(command.trim()).replace(/\s+/g, " ");
}

/** A standalone command that can be cited as evidence: no chaining or shell syntax. */
export function isVerificationCommand(command: string): boolean {
  const standalone = withoutWorkingDirectory(command.trim()).replace(/\s+2>&1$/, "");
  return Boolean(
    standalone &&
    !/[;&|`$\r\n]/.test(standalone) &&
    !/(?:^|\s)--(?:help|version)(?:\s|$)/.test(standalone) &&
    !MUTATING_FLAG.test(standalone) &&
    !NO_OP_COMMAND.test(standalone) &&
    CHECK_COMMAND.test(standalone),
  );
}

/** True when any segment of a compound command is a whitelisted check. */
export function runsVerificationCommand(command: string): boolean {
  return command.split(/[;&|\r\n]+/).some((part) => isVerificationCommand(part));
}

/** A whitelisted check, or any standalone custom command explained by a reason. */
export function checkCommand(command: string, reason?: string): boolean {
  const standalone = withoutWorkingDirectory(command.trim()).replace(/\s+2>&1$/, "");
  if (
    !standalone ||
    /[;&|`$\r\n]/.test(standalone) ||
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
