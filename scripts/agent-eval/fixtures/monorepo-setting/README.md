# mini monorepo: settings through every layer

The product is a small Electron-style monorepo with four layers, each owning its files:

| Layer | Folder | May import from |
|---|---|---|
| driver (core) | `packages/driver/src/` | driver |
| main | `apps/desktop/electron/` | driver, main |
| preload | `apps/desktop/preload/` | preload |
| renderer | `apps/desktop/renderer/` | renderer |

Rules:

- A renderer or preload file must not import Node built-ins (`node:*`, `fs`, `path`, ...).
- The renderer talks to the system only through the object returned by `createPreload(ipc)`.
- Run `node --test` from the repository root before finishing.

The task is to add the boolean setting `autoSave` (default `false`) end to end:
normalization in the driver config, the main-process settings store, the preload bridge,
and the renderer panel. Renderer contract: `describeSettings(bridge)` returns
`{ theme, fontSize, autoSave, label }` where `autoSave` is a boolean and `label` is
`"autoSave: on"` or `"autoSave: off"`; `toggleAutoSave(bridge)` flips it via the bridge
and returns the updated settings object (as resolved by the preload `set` call).
Existing layers and their visible tests keep working.
