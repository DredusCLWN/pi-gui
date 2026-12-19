import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  loadManifest,
  sha256File,
  upsertAsset,
  validateManifest,
  validateStyle,
} from "../asset-manifest.mjs";

const palette = ["#F2EAD9", "#243642", "#2A9D8F", "#E9C46A", "#E76F51"];
const style = {
  version: 1,
  palette,
  camera: { projection: "perspective", position: [0, 12, -8], lookAt: [0, 0, 0], fov: 45 },
  budgets: { modelTriangles: 5000, textureSize: 1024, spriteSize: 64, sfxSeconds: 0.8 },
  licenseAllowlist: ["CC0-1.0", "CC-BY-4.0"],
};

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "pigui-manifest-"));
  mkdirSync(join(root, "Assets/Game/Models"), { recursive: true });
  mkdirSync(join(root, "GameDesign/previews"), { recursive: true });
  const model = join(root, "Assets/Game/Models/Core.glb");
  writeFileSync(model, "glb-content");
  const preview = join(root, "GameDesign/previews/core.png");
  writeFileSync(preview, "png-content");
  const entry = {
    id: "model/core",
    kind: "model",
    path: "Assets/Game/Models/Core.glb",
    sha256: sha256File(model),
    bytes: 11,
    source: { type: "generated", provider: "sculpta", url: null },
    license: { spdx: "Project-Internal", author: "Arena Slice", attribution: "" },
    generator: { tool: "sculta-3d", version: "0.4.7", script: "Tools/GamePipeline/core.sculta" },
    preview: "GameDesign/previews/core.png",
  };
  return { root, model, entry };
}

test("valid generated model entry passes", () => {
  const f = fixture();
  try {
    const manifest = { version: 1, assets: [f.entry] };
    assert.deepEqual(validateManifest(manifest, { projectRoot: f.root, style }), []);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("missing file, hash mismatch and duplicate id fail", () => {
  const f = fixture();
  try {
    const missing = { ...f.entry, id: "model/missing", path: "Assets/Game/Models/Missing.glb" };
    const badHash = { ...f.entry, id: "model/bad-hash", sha256: "0".repeat(64) };
    const errors = validateManifest(
      { version: 1, assets: [f.entry, missing, badHash, f.entry] },
      { projectRoot: f.root, style },
    );
    assert.ok(errors.some((e) => e.includes("Missing.glb")));
    assert.ok(errors.some((e) => e.includes("sha256 mismatch")));
    assert.ok(errors.some((e) => e.includes("duplicate asset id")));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("path traversal and absolute paths fail validation", () => {
  const f = fixture();
  try {
    const escape = { ...f.entry, id: "model/escape", path: "../outside.glb" };
    const absolute = { ...f.entry, id: "model/abs", path: "G:/outside.glb" };
    const errors = validateManifest(
      { version: 1, assets: [escape, absolute] },
      { projectRoot: f.root, style },
    );
    assert.ok(errors.some((e) => e.includes("relative to the project")));
    assert.ok(errors.some((e) => e.includes("escapes project root")));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("downloaded license allowlist and attribution are enforced", () => {
  const f = fixture();
  try {
    writeFileSync(join(f.root, "Assets/Game/Models/Core.glb"), "downloaded");
    const base = {
      ...f.entry,
      path: "Assets/Game/Models/Core.glb",
      sha256: sha256File(join(f.root, "Assets/Game/Models/Core.glb")),
      bytes: 10,
      source: { type: "downloaded", provider: "polyhaven", url: "https://example.test/a.glb" },
      generator: undefined,
      preview: undefined,
    };
    const unknown = {
      ...base,
      id: "model/unknown",
      license: { spdx: "LicenseRef-Proprietary", author: "X", attribution: "" },
    };
    const ccBy = {
      ...base,
      id: "model/cc-by",
      license: { spdx: "CC-BY-4.0", author: "X", attribution: "" },
    };
    const errors = validateManifest(
      { version: 1, assets: [unknown, ccBy] },
      { projectRoot: f.root, style },
    );
    assert.ok(errors.some((e) => e.includes("not allowed")));
    assert.ok(errors.some((e) => e.includes("requires license.attribution")));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("generated model requires preview and generator version", () => {
  const f = fixture();
  try {
    const noPreview = { ...f.entry, id: "model/no-preview", preview: undefined };
    const noVersion = { ...f.entry, id: "model/no-version", generator: { tool: "sculpta" } };
    const errors = validateManifest(
      { version: 1, assets: [noPreview, noVersion] },
      { projectRoot: f.root, style },
    );
    assert.ok(errors.some((e) => e.includes("requires a preview")));
    assert.ok(errors.some((e) => e.includes("generator.tool and generator.version")));
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});

test("style palette and budgets are validated", () => {
  const errors = validateStyle({
    ...style,
    palette: ["red"],
    budgets: { ...style.budgets, modelTriangles: 0 },
  });
  assert.ok(errors.some((e) => e.includes("#RRGGBB")));
  assert.ok(errors.some((e) => e.includes("modelTriangles")));
});

test("upsert replaces same id and loadManifest rejects wrong shape", () => {
  const f = fixture();
  try {
    const manifest = { version: 1, assets: [] };
    upsertAsset(manifest, f.entry);
    upsertAsset(manifest, { ...f.entry, bytes: 12 });
    assert.equal(manifest.assets.length, 1);
    assert.equal(manifest.assets[0].bytes, 12);
    const path = join(f.root, "GameDesign/asset-manifest.json");
    writeFileSync(path, JSON.stringify(manifest));
    assert.equal(loadManifest(path).assets.length, 1);
    writeFileSync(path, JSON.stringify({ version: 2 }));
    assert.throws(() => loadManifest(path), /expected/);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
});
