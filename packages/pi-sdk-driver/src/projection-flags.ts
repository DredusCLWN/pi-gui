/**
 * Request-only projection rewrites earlier messages when a message crosses a "recent" boundary.
 * Strata caches an exact prompt prefix (measured: 161 ms cached vs 860 ms cold at 2.6k tokens), so
 * a boundary that moves on every tool result throws away the cache for everything after it.
 * Anchoring the boundary to the last user message keeps the prefix byte-stable within a run.
 */
export function stableProjectionEnabled(
  env: string | undefined = process.env.PI_GUI_STABLE_PROJECTION,
): boolean {
  return env === "1";
}

export function lastUserIndex(messages: readonly { readonly role?: string }[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") return index;
  }
  return -1;
}
