import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSettings, mergeSettings } from "../packages/driver/src/config.js";
import { createMain } from "../apps/desktop/electron/main.js";
import { createPreload } from "../apps/desktop/preload/index.js";
import { describeSettings } from "../apps/desktop/renderer/panel.js";

test("settings defaults and normalization stay compatible", () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.theme, "dark");
  assert.equal(defaults.fontSize, 13);
  assert.equal(mergeSettings(defaults, { theme: "light" }).theme, "light");
});

test("settings flow from main through preload into the renderer", () => {
  const app = createMain();
  const bridge = createPreload(app.ipc);
  const described = describeSettings(bridge);
  assert.equal(described.theme, "dark");
  assert.equal(described.fontSize, 13);
});
