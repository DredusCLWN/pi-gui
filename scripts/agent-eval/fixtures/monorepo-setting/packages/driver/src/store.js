// In-memory persistence boundary for settings; the Electron main layer owns disk I/O.
export function createSettingsStore(initial = { theme: "dark", fontSize: 13 }) {
  let current = { ...initial };
  return {
    read() {
      return { ...current };
    },
    write(next) {
      current = { ...next };
    },
  };
}
