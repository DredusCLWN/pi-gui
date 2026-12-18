import { normalizedVerificationCommand, runsVerificationCommand } from "./verification-command.js";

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
