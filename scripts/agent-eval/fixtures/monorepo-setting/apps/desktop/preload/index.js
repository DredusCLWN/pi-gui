// Preload layer: the only bridge between renderer and main. Must expose a minimal,
// Node-free surface (plain functions returning data), never `ipcRenderer` itself.
export function createPreload(ipc) {
  return {
    settings: {
      get: () => ipc.invoke("settings:get"),
      set: (patch) => ipc.invoke("settings:set", patch),
    },
  };
}
