import { isAbsolute, resolve } from "node:path";

export type ShellBackgroundKind = "powershell-background" | "cmd-background" | "posix-background";

/** Conservative detection of commands that ask the shell to return before a child finishes. */
export function shellBackgroundKind(command: string): ShellBackgroundKind | undefined {
  if (/\bStart-(?:Process|Job|ThreadJob)\b/i.test(command)) return "powershell-background";
  if (/(?:^|[;&|]\s*)start\s+\/b\b/i.test(command)) return "cmd-background";
  if (/(?:^|[^>])&\s*$/.test(command.trim())) return "posix-background";
  return undefined;
}

const CWD_CHANGE =
  /^\s*(?:cd|Set-Location|sl)\s+(?:(?:\/d|-Path)\s+)?(?:"([^"]+)"|'([^']+)'|([^;&|\r\n]+?))\s*(?:&&|;|\r?\n|$)/i;

/**
 * Follows leading literal cd/Set-Location segments so shell metadata reports the
 * directory later commands actually use. Dynamic paths (variables, ~, -) stay at base.
 */
export function effectiveShellCwd(command: string, baseCwd: string): string {
  let cwd = baseCwd;
  let rest = command.trim();
  for (let count = 0; count < 8; count += 1) {
    const match = CWD_CHANGE.exec(rest);
    if (!match) break;
    const target = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (!target || target === "-" || /[$%`]/.test(target) || target.startsWith("~")) break;
    cwd = isAbsolute(target) ? resolve(target) : resolve(cwd, target);
    rest = rest.slice(match[0].length).trimStart();
  }
  return cwd;
}

export function shellResultHint(metadata: {
  readonly cwd: string;
  readonly baseCwd: string;
  readonly background?: ShellBackgroundKind;
}): string | undefined {
  const lines: string[] = [];
  if (metadata.cwd !== metadata.baseCwd) lines.push(`Shell cwd: ${metadata.cwd}`);
  if (metadata.background) {
    lines.push(
      `Shell background (${metadata.background}): the shell returned before background work necessarily finished; verify its result or PID before treating it as complete`,
    );
  }
  return lines.length > 0 ? `[${lines.join(" | ")}]` : undefined;
}
