import {
  normalizedVerificationCommand,
  runsVerificationCommand,
  verificationTargetKey,
} from "./verification-command.js";

export interface CachedVerificationCheck {
  readonly fingerprint: string;
  readonly output: string;
  readonly literalOutputLength: number;
  readonly cachedAt: string;
  readonly exitCode: number;
  /** Optional digest of the original output when the cache stores a bounded excerpt. */
  readonly digest?: string;
  /** Source-mutation generation when this result was recorded; a newer mutation invalidates it. */
  readonly sourceGeneration?: number;
}

const MAX_ENTRIES = 16;
const MAX_CACHED_OUTPUT_CHARS = 12_000;

export interface FailedVerificationCheck {
  readonly fingerprint: string;
  readonly output: string;
  readonly literalOutputLength: number;
  readonly firstFailure: string;
  readonly cachedAt: string;
  readonly exitCode: number;
  readonly callId: string;
  readonly sourceGeneration?: number;
}

export function failedVerificationCacheKey(command: string, cwd: string): string | undefined {
  if (!runsVerificationCommand(command)) return undefined;
  const target = verificationTargetKey(command);
  return target ? `${cwd}\0${target}` : undefined;
}

export class VerificationFailureCache {
  private readonly entries = new Map<string, FailedVerificationCheck>();

  get(
    key: string,
    fingerprint: string,
    sourceGeneration?: number,
  ): FailedVerificationCheck | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (
      entry.fingerprint !== fingerprint ||
      (sourceGeneration !== undefined &&
        entry.sourceGeneration !== undefined &&
        entry.sourceGeneration !== sourceGeneration)
    ) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  set(key: string, entry: FailedVerificationCheck): void {
    this.entries.set(key, entry);
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Extract the first actionable failure from a bounded or saved shell output. */
export function firstVerificationFailure(text: string, maxChars = 900): string {
  const lines = text
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd());
  const failingMarker = lines.findIndex((line) => /^(?:✖\s+)?failing tests:?$/i.test(line.trim()));
  let start = -1;
  if (failingMarker >= 0) {
    start = lines.findIndex(
      (line, index) => index > failingMarker && /^\s*(?:✖\s+|not ok\b)/i.test(line),
    );
    if (start > 0 && /^\s*test at\s+/i.test(lines[start - 1] ?? "")) start -= 1;
  }
  if (start < 0) {
    start = lines.findIndex((line) =>
      /^\s*(?:✖\s+|not ok\b)|^\s*(?:FAIL|ERROR|Error:|AssertionError|TypeError|ReferenceError|SyntaxError)\b|\berror TS\d+\b|\bERR_[A-Z_]+\b/.test(
        line,
      ),
    );
  }
  if (start < 0) start = lines.findIndex((line) => line.trim().length > 0);
  if (start < 0) return "(no failure output captured)";
  const picked: string[] = [];
  let chars = 0;
  for (let index = start; index < lines.length && picked.length < 10; index += 1) {
    const line = lines[index] ?? "";
    if (picked.length > 0 && /^\s*test at\s+/i.test(line)) break;
    if (
      /^\s*(?:Command exited with code|Check ID:|\[Workflow repair\]|\[Verification summary)/.test(
        line,
      )
    )
      break;
    if (/^\s*ℹ\s+(?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(line)) break;
    if (chars + line.length + 1 > maxChars) {
      const rest = maxChars - chars - 1;
      if (rest > 16) picked.push(line.slice(0, rest));
      break;
    }
    picked.push(line);
    chars += line.length + 1;
  }
  const excerpt = picked.join("\n").trim();
  return excerpt
    ? excerpt.length > maxChars
      ? `${excerpt.slice(0, maxChars - 1)}…`
      : excerpt
    : "(no failure output captured)";
}

export function cachedVerificationFailureMessage(
  entry: FailedVerificationCheck,
  command: string,
): string {
  return [
    `[Cached failing verification result: call ${entry.callId} already failed with exit code ${entry.exitCode} on an unchanged workspace at ${entry.cachedAt}; no shell rerun was performed.]`,
    `Command: ${command.replace(/\s+/g, " ").trim().slice(0, 200)}`,
    `First failure:\n${entry.firstFailure}`,
    `Next: inspect or filter the stored output from call ${entry.callId} with transcript_output (id ${entry.callId}, query for a phrase from the first failure, or id+offset; load it with tool_search if deferred). Fix that first failure or report the blocker. After a relevant source edit or environment change, the same check runs fresh.`,
  ].join("\n");
}

/** Identical normalized check + effective cwd only; non-verification commands are never cached. */
export function verificationCacheKey(command: string, cwd: string): string | undefined {
  if (!runsVerificationCommand(command)) return undefined;
  const normalized = normalizedVerificationCommand(command);
  return normalized ? `${cwd}\0${normalized}` : undefined;
}

export class VerificationCheckCache {
  private readonly entries = new Map<string, CachedVerificationCheck>();

  get(
    key: string,
    fingerprint: string,
    sourceGeneration?: number,
  ): CachedVerificationCheck | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (
      entry.fingerprint !== fingerprint ||
      (sourceGeneration !== undefined &&
        entry.sourceGeneration !== undefined &&
        entry.sourceGeneration !== sourceGeneration)
    ) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  set(key: string, entry: CachedVerificationCheck): void {
    this.entries.set(key, entry);
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export function truncateCachedOutput(output: string): {
  text: string;
  literalLength: number;
} {
  if (output.length <= MAX_CACHED_OUTPUT_CHARS) {
    return { text: output, literalLength: output.length };
  }
  return {
    text: `[Cached output truncated to last ${MAX_CACHED_OUTPUT_CHARS} chars; original length ${output.length}]\n${output.slice(-MAX_CACHED_OUTPUT_CHARS)}`,
    literalLength: output.length,
  };
}

export function cachedVerificationMessage(entry: CachedVerificationCheck, command: string): string {
  return [
    `[Cached verification result: \`${command}\` already succeeded on an unchanged workspace at ${entry.cachedAt}; no shell rerun was performed. Reuse this result as evidence, or change source files / send a new request to force a fresh run.]`,
    entry.output,
  ]
    .filter(Boolean)
    .join("\n");
}
