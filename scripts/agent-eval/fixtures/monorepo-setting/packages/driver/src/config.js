// Core layer: the single source of truth for settings and their defaults.
export const DEFAULT_SETTINGS = Object.freeze({
  theme: "dark",
  fontSize: 13,
});

export function normalizeSettings(input) {
  return {
    theme: input?.theme === "light" ? "light" : "dark",
    fontSize: Number.isFinite(input?.fontSize) ? Math.max(10, Math.min(24, input.fontSize)) : 13,
  };
}

export function mergeSettings(base, patch) {
  return normalizeSettings({ ...base, ...patch });
}
