import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createContractsTemplate, createUnityEvidenceTemplate } from "../contracts-template.mjs";
import { synthesizeSfx } from "../generate-sfx.mjs";
import { encodePng } from "../generate-sprites.mjs";
import { runFinal, runGate } from "../gameflow.mjs";
import { readWavInfo } from "../asset-manifest.mjs";

const PIPELINE_DIR = dirname(fileURLToPath(import.meta.url)) + "/..";
const TOOLS = [
  "asset-manifest.mjs",
  "check-assets.mjs",
  "check-game-contracts.mjs",
  "check-production-assets.mjs",
  "check-ui-contract.mjs",
  "check-visuals.mjs",
  "check-unity-evidence.mjs",
  "game-browser-common.mjs",
  "game-platform.mjs",
  "license-report.mjs",
  "check-unity-evidence.mjs",
];

function writeJson(root, relativePath, value) {
  const absolute = join(root, relativePath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function png(seed) {
  const rgba = Buffer.alloc(96 * 96 * 4);
  for (let i = 0; i < 96 * 96; i += 1) {
    rgba[i * 4] = (seed * 31 + i) % 255;
    rgba[i * 4 + 1] = (seed * 17 + i * 3) % 255;
    rgba[i * 4 + 2] = (seed * 7 + i * 5) % 255;
    rgba[i * 4 + 3] = 255;
  }
  return encodePng(96, 96, rgba);
}

function makeUnityFixture() {
  const root = mkdtempSync(join(tmpdir(), "pigui-unity-pipeline-"));
  mkdirSync(join(root, "ProjectSettings"), { recursive: true });
  writeFileSync(join(root, "ProjectSettings/ProjectSettings.asset"), "productName: Unity Proj\n");
  mkdirSync(join(root, "Assets/Game/Scripts"), { recursive: true });
  mkdirSync(join(root, "Assets/Game/UI"), { recursive: true });
  writeFileSync(
    join(root, "Assets/Game/Scripts/GameController.cs"),
    `public class GameController {\n  string title = "Unity Proj";\n  string menu = "Play";\n  string win = "Victory";\n  string lose = "Game Over";\n  string controls = "WASD to move";\n  string credits = "Made with free assets";\n  string cue = "pickup";\n  string feel = "pickup";\n  string saveKey = "unity-proj.save.v1";\n}\n`,
  );
  writeFileSync(
    join(root, "Assets/Game/UI/Hud.uss"),
    `.hud { -unity-font-definition: url("unity-font.woff2"); color: #F2EAD9; background-color: #0E161B; border-color: #243642 #2A9D8F #E9C46A #E76F51; }\n.icon { background-image: url("hud-icon.png"); }\n`,
  );
  const toolsDir = join(root, "Tools/GamePipeline");
  mkdirSync(toolsDir, { recursive: true });
  for (const tool of TOOLS) {
    cpSync(join(PIPELINE_DIR, tool), join(toolsDir, tool));
  }
  mkdirSync(join(root, "Builds/WebGL"), { recursive: true });
  writeFileSync(
    join(root, "Builds/WebGL/index.html"),
    "<!doctype html><script src='app.js'></script>",
  );
  writeFileSync(join(root, "Builds/WebGL/app.js"), "console.log('unity build');\n");

  mkdirSync(join(root, "public/assets/audio"), { recursive: true });
  mkdirSync(join(root, "public/assets/fonts"), { recursive: true });
  mkdirSync(join(root, "public/assets/icons"), { recursive: true });
  mkdirSync(join(root, "GameDesign/previews/style-anchors"), { recursive: true });
  writeFileSync(join(root, "public/assets/audio/pickup.wav"), synthesizeSfx("collect"));
  writeFileSync(join(root, "public/assets/fonts/unity-font.woff2"), Buffer.from("wOF2-unity"));
  writeFileSync(join(root, "public/assets/icons/hud-icon.png"), png(1));
  writeFileSync(join(root, "public/assets/icons/hud-sprite.png"), png(2));
  for (let i = 0; i < 4; i += 1) {
    writeFileSync(join(root, `GameDesign/previews/style-anchors/anchor-${i}.png`), png(10 + i));
  }
  writeFileSync(join(root, "GameDesign/previews/ui-menu.png"), png(3));
  writeFileSync(join(root, "GameDesign/previews/ui-hud.png"), png(4));

  const style = {
    version: 1,
    title: "Unity Proj",
    theme: "abandoned lighthouse",
    genre: "top-down survival",
    mood: "tense",
    motifs: { allowed: ["lantern"], forbidden: ["neon"] },
    palette: ["#0E161B", "#243642", "#2A9D8F", "#E9C46A", "#E76F51", "#F2EAD9"],
    camera: { projection: "perspective", position: [0, 14, 10], lookAt: [0, 0, 0], fov: 45 },
    budgets: {
      modelTriangles: 5000,
      textureSize: 1024,
      spriteSize: 256,
      sfxSeconds: 0.8,
      audioPeak: 0.98,
    },
    licenseAllowlist: ["CC0-1.0", "OFL-1.1"],
    uiContract: {
      references: [
        { source: "Game UI Database", title: "HUD", takeaway: "minimal corner HUD" },
        { source: "Interface In Game", title: "Menu", takeaway: "framed title screen" },
      ],
      fontAsset: "font/unity",
      iconPack: "Unity icon sheet",
      paletteRoles: {
        background: "#0E161B",
        surface: "#243642",
        text: "#F2EAD9",
        primary: "#2A9D8F",
        accent: "#E9C46A",
        danger: "#E76F51",
      },
      layout: { menu: "framed menu", hud: "corner HUD", cards: "three cards" },
      forbidden: ["system-font", "emoji-icons", "generic-dark-panels"],
    },
    anchors: [0, 1, 2, 3].map((i) => `GameDesign/previews/style-anchors/anchor-${i}.png`),
    assetPolicy: {
      requireExternalResources: true,
      requireFitMetadata: true,
      requireUiContract: true,
      minDownloadedAssets: 4,
      requiredDownloadedKinds: ["audio", "font", "icon"],
      requiredDownloadedKindGroups: [["sprite", "model", "texture", "material", "hdri", "ui"]],
      forbidPlaceholderGenerators: ["procedural-sprites", "procedural-sfx"],
      requireSearchEvidence: true,
      requireAnchors: true,
      minAnchors: 4,
    },
  };
  writeJson(root, "GameDesign/style-bible.json", style);
  const fit = { style: "layered indies", theme: "lighthouse", genre: "survival" };
  const downloaded = (provider, url, spdx, author, attribution = "") => ({
    type: "downloaded",
    provider,
    url,
    title: "asset",
    license: { spdx, author, attribution },
  });
  const wavInfo = readWavInfo(join(root, "public/assets/audio/pickup.wav"));
  const manifest = {
    version: 1,
    assets: [
      {
        id: "audio/pickup",
        kind: "audio",
        path: "public/assets/audio/pickup.wav",
        seconds: Number(wavInfo.seconds.toFixed(3)),
        source: downloaded(
          "kenney",
          "https://kenney.nl/assets/interface-sounds",
          "CC0-1.0",
          "Kenney",
        ),
        fit,
        license: { spdx: "CC0-1.0", author: "Kenney", attribution: "" },
      },
      {
        id: "font/unity",
        kind: "font",
        path: "public/assets/fonts/unity-font.woff2",
        source: downloaded(
          "google-fonts",
          "https://fonts.google.com/specimen/Hud",
          "OFL-1.1",
          "Font Author",
          "OFL-1.1 Font Author",
        ),
        fit,
        license: { spdx: "OFL-1.1", author: "Font Author", attribution: "OFL-1.1 Font Author" },
      },
      {
        id: "icon/hud",
        kind: "icon",
        path: "public/assets/icons/hud-icon.png",
        width: 96,
        height: 96,
        source: downloaded("kenney", "https://kenney.nl/assets/ui-pack", "CC0-1.0", "Kenney"),
        fit,
        license: { spdx: "CC0-1.0", author: "Kenney", attribution: "" },
      },
      {
        id: "sprite/hud",
        kind: "sprite",
        path: "public/assets/icons/hud-sprite.png",
        width: 96,
        height: 96,
        source: downloaded("kenney", "https://kenney.nl/assets/ui-pack", "CC0-1.0", "Kenney"),
        fit,
        license: { spdx: "CC0-1.0", author: "Kenney", attribution: "" },
      },
    ].map((entry) => {
      const content = readFileSync(join(root, entry.path));
      return { ...entry, bytes: content.length, sha256: hashFile(entry.path, root) };
    }),
  };
  writeJson(root, "GameDesign/asset-manifest.json", manifest);

  const contracts = createContractsTemplate();
  contracts.intake = {
    askedTopics: ["genre", "theme", "mood", "gameplay", "screen-flow", "ui", "audio", "scope"],
    userConfirmed: true,
    summary: "Unity lighthouse slice confirmed",
    confirmation: {
      confirmedByUser: true,
      userQuote: "Confirmed Unity lighthouse slice",
      confirmedAt: "2026-01-01T00:00:00.000Z",
    },
  };
  contracts.gameplay = {
    title: "Unity Proj",
    coreVerbs: ["move", "interact"],
    states: ["menu", "playing", "gameover"],
    transitions: [
      { from: "menu", to: "playing", trigger: "start" },
      { from: "playing", to: "gameover", trigger: "hp 0" },
      { from: "gameover", to: "menu", trigger: "restart" },
    ],
    winCondition: "escape",
    loseCondition: "hp 0",
    restart: "restart",
    targetSessionSeconds: 120,
  };
  contracts.audio = {
    autoplayUnlock: true,
    volumeControls: ["master", "music", "sfx"],
    cues: [{ id: "pickup", intent: "pickup", assetId: "audio/pickup", bus: "sfx" }],
  };
  contracts.copy = {
    language: "en",
    title: "Unity Proj",
    tone: "tense",
    requiredStrings: {
      menu: ["Play"],
      win: ["Victory"],
      lose: ["Game Over"],
      controls: ["WASD to move"],
      credits: ["Made with free assets"],
    },
    forbidden: ["TODO"],
  };
  contracts.feel = {
    events: [
      { id: "pickup", feedback: ["sfx:pickup", "vfx:spark"], reducedMotion: "static pulse" },
    ],
  };
  contracts.save = {
    version: 1,
    storage: "PlayerPrefs",
    key: "unity-proj.save.v1",
    fields: { best: 0 },
    reset: true,
    migration: "v1",
    corruptionFallback: "defaults",
  };
  contracts.controls = {
    devices: ["keyboard"],
    inputMap: [{ action: "move", keys: ["KeyW"] }],
    focusManagement: "visible focus",
    touchTargetPx: 44,
    viewports: [
      { width: 1280, height: 720 },
      { width: 390, height: 844 },
    ],
    reducedMotion: true,
  };
  contracts.perfQa = {
    browser: "Unity WebGL",
    metrics: {
      frameMs: 33,
      heapMB: 512,
      drawCalls: 150,
      triangles: 50000,
      initialBundleBytes: 5 * 1024 * 1024,
    },
    screenshots: ["ui-menu.png", "ui-hud.png"],
    perfReport: "GameDesign/perf-report.json",
    evidence: "GameDesign/qa-evidence.md",
  };
  contracts.attribution = { file: "ATTRIBUTION.md", includeInCredits: true };
  writeJson(root, "GameDesign/contracts.json", contracts);
  writeFileSync(
    join(root, "GameDesign/decisions.md"),
    '# Decisions\n\n## Intake\n\n- User confirmed: "Confirmed Unity lighthouse slice".\n',
  );
  writeFileSync(join(root, "GameDesign/qa-evidence.md"), "# QA Evidence\n");
  writeFileSync(join(root, "ATTRIBUTION.md"), "# Attribution\n\n- OFL-1.1 Font Author\n");
  const evidence = createUnityEvidenceTemplate();
  evidence.generatedAt = "2026-01-01T00:00:00.000Z";
  evidence.editMode = { command: "unity-mcp test editmode", passed: 6, failed: 0 };
  evidence.playMode = { command: "unity-mcp test playmode", passed: 4, failed: 0 };
  evidence.metrics = {
    avgFrameMs: 16.7,
    p95FrameMs: 17.2,
    drawCalls: 20,
    triangles: 900,
    heapMB: 120,
  };
  writeJson(root, "GameDesign/unity-evidence.json", evidence);

  for (const args of [
    ["init", "-q"],
    ["config", "user.email", "audit@example.test"],
    ["config", "user.name", "audit"],
    ["config", "core.autocrlf", "false"],
    ["add", "-A"],
    ["commit", "-qm", "unity fixture"],
  ]) {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  }
  return root;
}

function hashFile(relativePath, root) {
  return createHash("sha256")
    .update(readFileSync(join(root, relativePath)))
    .digest("hex");
}

test("Unity pipeline passes platform gates/final without web-only assumptions and blocks failures", () => {
  const root = makeUnityFixture();
  try {
    assert.equal(runGate(root, "style").ok, true, runGate(root, "style").errors.join("\n"));
    const assets = runGate(root, "assets");
    assert.equal(assets.ok, true, assets.steps.map((s) => s.output).join("\n"));
    const gameplay = runGate(root, "gameplay");
    assert.equal(gameplay.ok, true, gameplay.errors.join("\n"));
    const ui = runGate(root, "ui");
    assert.equal(ui.ok, true, ui.errors.join("\n"));
    const evidence = runGate(root, "evidence");
    assert.equal(evidence.ok, true, evidence.errors.join("\n"));
    const contractsCheck = spawnSync(
      process.execPath,
      ["Tools/GamePipeline/check-game-contracts.mjs", "--project", "."],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(contractsCheck.status, 0, contractsCheck.stderr);
    const final = runFinal(root);
    assert.equal(final.ok, true, final.steps.map((s) => `${s.label}:${s.output}`).join("\n"));

    const evidencePath = join(root, "GameDesign/unity-evidence.json");
    const broken = JSON.parse(readFileSync(evidencePath, "utf8"));
    broken.playMode.failed = 1;
    writeJson(root, "GameDesign/unity-evidence.json", broken);
    const brokenEvidence = runGate(root, "evidence");
    assert.equal(brokenEvidence.ok, false);
    assert.match(brokenEvidence.errors.join("\n"), /playMode\.failed must be 0/);
    writeFileSync(join(root, "GameDesign/unity-evidence.json"), "{}\n");
    assert.equal(runGate(root, "gameplay").ok, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
