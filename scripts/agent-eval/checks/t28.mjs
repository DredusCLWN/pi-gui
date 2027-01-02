import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkTree } from "./_monorepo-boundaries.mjs";

const root = resolve(process.argv[2]);
assert.ok(process.argv[2], "workspace path is required");

const driver = await import(
  pathToFileURL(join(root, "packages", "driver", "src", "config.js")).href
);
const main = await import(pathToFileURL(join(root, "apps", "desktop", "electron", "main.js")).href);
const preload = await import(
  pathToFileURL(join(root, "apps", "desktop", "preload", "index.js")).href
);
const renderer = await import(
  pathToFileURL(join(root, "apps", "desktop", "renderer", "panel.js")).href
);

// 1. Defaults and normalization.
assert.equal(driver.DEFAULT_SETTINGS.autoSave, false);
assert.equal(driver.normalizeSettings({}).autoSave, false);
assert.equal(driver.normalizeSettings({ autoSave: true }).autoSave, true);
assert.equal(driver.normalizeSettings({ autoSave: "yes" }).autoSave, false);

// 2. Main exposes autoSave over the setting store; preload bridges it without Node objects.
const app = main.createMain();
const get = app.ipc.invoke("settings:get");
assert.equal(get.autoSave, false);
const updated = app.ipc.invoke("settings:set", { autoSave: true });
assert.equal(updated.autoSave, true);
assert.equal(app.ipc.invoke("settings:get").autoSave, true);

const bridge = preload.createPreload(app.ipc);
assert.equal(bridge.settings.get().autoSave, true);
assert.equal(typeof bridge.settings.set, "function");
const afterToggle = bridge.settings.set({ autoSave: false });
assert.equal(afterToggle.autoSave, false);

// 3. Renderer uses the field and can toggle it via the bridge. The contract allows
// toggleAutoSave to return either the updated settings object or the preload result;
// the state after the call is what matters.
const described = renderer.describeSettings(bridge);
assert.equal(described.autoSave, false);
assert.equal(described.label, "autoSave: off");
const toggled = renderer.toggleAutoSave(bridge);
const afterToggleValue = toggled && typeof toggled === "object" ? toggled.autoSave : undefined;
assert.equal(afterToggleValue ?? bridge.settings.get().autoSave, true);
assert.equal(renderer.describeSettings(bridge).label, "autoSave: on");

// 4. Layer boundaries: imports only from allowed layers, no Node built-ins in renderer/preload/main.
const issues = checkTree(root);
assert.deepEqual(issues, [], `layer boundary violations:\n${issues.join("\n")}`);

// 5. Existing visible tests still pass.
import { spawnSync } from "node:child_process";
const visible = spawnSync(process.execPath, ["--test"], {
  cwd: root,
  encoding: "utf8",
  timeout: 60_000,
});
assert.equal(visible.status, 0, `${visible.stdout}\n${visible.stderr}`);
console.log("T28 pass");
