// Electron main layer: owns the settings store and answers renderer requests over IPC.
import { createSettingsStore, mergeSettings } from "../../../packages/driver/src/index.js";

export function createMain({ store = createSettingsStore(), ipc = createFakeIpc() } = {}) {
  ipc.handle("settings:get", () => store.read());
  ipc.handle("settings:set", (_event, patch) => {
    const next = mergeSettings(store.read(), patch);
    store.write(next);
    return next;
  });
  return { store, ipc };
}

export function createFakeIpc() {
  const handlers = new Map();
  return {
    handle(channel, handler) {
      handlers.set(channel, handler);
    },
    invoke(channel, ...args) {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`no handler for ${channel}`);
      return handler({}, ...args);
    },
    channels() {
      return [...handlers.keys()];
    },
  };
}
