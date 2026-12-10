/**
 * Preview navigation policy: the embedded browser may only reach a local dev server.
 * It never follows a remote host, credentials, or a non-http scheme.
 */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

/** Returns a normalized http(s) URL for a local host, or undefined when it is not allowed. */
export function normalizePreviewUrl(input: string): string | undefined {
  const trimmed = input.trim();
  if (!trimmed) return undefined;
  // A bare host:port such as "localhost:3000" is not a scheme; only "scheme://" is kept.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.username || url.password) return undefined;
  if (!LOCAL_HOSTS.has(hostOf(url))) return undefined;
  return url.toString();
}

/** True for URLs the preview guest may load or navigate to. */
export function isAllowedPreviewUrl(value: string): boolean {
  return normalizePreviewUrl(value) !== undefined;
}
