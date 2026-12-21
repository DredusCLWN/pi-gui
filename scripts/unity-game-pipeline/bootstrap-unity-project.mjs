#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..", "..");
const TEMPLATE_DIR = join(SCRIPT_DIR, "templates", "unity-project");
const STARTER_ASSETS = join(SCRIPT_DIR, "templates", "unity-starter", "Assets");
const THIRD_PARTY_DOCS = join(REPO_ROOT, "docs", "third-party", "awesome-gamedev-agent-skills");
const PROJECT_SKILLS = [
  "unity-game-production",
  "game-loop",
  "web-game-playtest",
  "unity-build-size",
  "create-game-assets",
  "shader-programming",
  "audio-design",
  "game-ui-ux",
  "game-feel",
  "input-systems",
  "save-systems",
  "camera-systems",
  "game-visuals",
  "game-docs",
  "performance-optimization",
  "unity-animation",
  "unity-physics",
  "unity-scriptableobjects",
  "unity-tilemap-2d",
  "unity-navmesh",
];

const DEFAULT_STYLE = {
  version: 1,
  title: "Game",
  palette: ["#F2EAD9", "#243642", "#2A9D8F", "#E9C46A", "#E76F51"],
  camera: { projection: "perspective", position: [0, 12, -8], lookAt: [0, 0, 0], fov: 45 },
  budgets: {
    modelTriangles: 5000,
    textureSize: 1024,
    spriteSize: 128,
    sfxSeconds: 0.8,
    audioPeak: 0.98,
  },
  licenseAllowlist: ["CC0-1.0", "CC-BY-4.0"],
};

function fail(message) {
  throw new Error(message);
}

export function bootstrapProject({
  target,
  title,
  unity,
  resolvePackages = false,
  gitInit = false,
}) {
  if (!target) fail("target is required");
  if (!title || !title.trim()) fail("title is required");
  const projectRoot = resolve(target);
  if (existsSync(projectRoot) && readdirSync(projectRoot).length > 0) {
    fail(`target directory is not empty: ${projectRoot}`);
  }
  for (const required of [
    TEMPLATE_DIR,
    STARTER_ASSETS,
    THIRD_PARTY_DOCS,
    join(REPO_ROOT, ".agents", "skills", "THIRD_PARTY_NOTICES.md"),
    ...PROJECT_SKILLS.map((name) => join(REPO_ROOT, ".agents", "skills", name)),
  ]) {
    if (!existsSync(required)) fail(`missing bootstrap source: ${required}`);
  }
  mkdirSync(projectRoot, { recursive: true });

  for (const name of PROJECT_SKILLS) {
    cpSync(
      join(REPO_ROOT, ".agents", "skills", name),
      join(projectRoot, ".agents", "skills", name),
      { recursive: true },
    );
  }
  cpSync(
    join(REPO_ROOT, ".agents", "skills", "THIRD_PARTY_NOTICES.md"),
    join(projectRoot, ".agents", "skills", "THIRD_PARTY_NOTICES.md"),
  );
  cpSync(
    THIRD_PARTY_DOCS,
    join(projectRoot, "docs", "third-party", "awesome-gamedev-agent-skills"),
    {
      recursive: true,
    },
  );
  cpSync(STARTER_ASSETS, join(projectRoot, "Assets"), { recursive: true });
  cpSync(join(TEMPLATE_DIR, "ProjectSettings"), join(projectRoot, "ProjectSettings"), {
    recursive: true,
  });
  mkdirSync(join(projectRoot, "Packages"), { recursive: true });
  cpSync(
    join(TEMPLATE_DIR, "Packages", "manifest.json"),
    join(projectRoot, "Packages", "manifest.json"),
  );
  cpSync(join(TEMPLATE_DIR, ".gitignore"), join(projectRoot, ".gitignore"));

  const toolsDir = join(projectRoot, "Tools", "GamePipeline");
  mkdirSync(toolsDir, { recursive: true });
  for (const entry of readdirSync(SCRIPT_DIR, { withFileTypes: true })) {
    if (entry.name === "templates" || entry.name === "bootstrap-unity-project.mjs") continue;
    cpSync(join(SCRIPT_DIR, entry.name), join(toolsDir, entry.name), { recursive: true });
  }

  const gameDesign = join(projectRoot, "GameDesign");
  mkdirSync(join(gameDesign, "previews"), { recursive: true });
  const style = { ...DEFAULT_STYLE, title };
  writeFileSync(
    join(gameDesign, "style-bible.json"),
    `${JSON.stringify(style, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    join(gameDesign, "asset-manifest.json"),
    `${JSON.stringify({ version: 1, assets: [] }, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    join(gameDesign, "decisions.md"),
    `# ${title} decisions\n\n- Bootstrapped from PIGUI unity-game-pipeline.\n- Unity: 6000.3.24f1.\n- Stack: .agents/skills/unity-game-production/references/agent-stack.md (PIGUI automation + optimized Noobik stack); apply the stack activation checklist before gameplay.\n- Free-only: CC0/CC-BY only; no paid providers or Asset Store automation.\n- Keep the local Unity Editor open; run tests/build through unity-mcp against the live Editor.\n`,
    "utf8",
  );
  writeFileSync(
    join(projectRoot, "AGENTS.md"),
    `# ${title} — Agent Context\n\n- Engine: Unity 6000.3.24f1 (pinned).\n- Default stack: \`.agents/skills/unity-game-production/references/agent-stack.md\` — read before changing packages, code, scenes, saves, render/UI/input, or build settings.\n- Asset policy: \`.agents/skills/unity-game-production/references/asset-policy.md\` (free-only + provenance).\n- Workflow: \`.agents/skills/unity-game-production/SKILL.md\`; pipeline tools live in \`Tools/GamePipeline/\`.\n- Imported craft skills live in \`.agents/skills/\` with PIGUI adaptation overrides; Apache-2.0 attribution is in \`docs/third-party/awesome-gamedev-agent-skills/\` and \`.agents/skills/THIRD_PARTY_NOTICES.md\`.\n- Project decisions/overrides: \`GameDesign/decisions.md\`.\n- Release proof requires a High-stripping WebGL build; Windows capture is dev-only. Keep the live Unity Editor open; edit scenes/prefabs through Unity MCP.\n`,
    "utf8",
  );

  const settingsPath = join(projectRoot, "ProjectSettings", "ProjectSettings.asset");
  let settings = readFileSync(settingsPath, "utf8");
  settings = settings.replace(/^  productName:.*$/m, `  productName: ${title}`);
  settings = settings.replace(/^  companyName:.*$/m, "  companyName: PIGUI");
  settings = settings.replace(/^  runInBackground:.*$/m, "  runInBackground: 0");
  settings = settings.replace(/^  activeInputHandler:.*$/m, "  activeInputHandler: 0");
  writeFileSync(settingsPath, settings, "utf8");

  const buildSettingsPath = join(projectRoot, "ProjectSettings", "EditorBuildSettings.asset");
  let buildSettings = readFileSync(buildSettingsPath, "utf8");
  buildSettings = buildSettings.replace(
    /  m_Scenes:[\s\S]*?(?=\n  m_configObjects:)/,
    "  m_Scenes: []",
  );
  writeFileSync(buildSettingsPath, buildSettings, "utf8");

  mkdirSync(join(projectRoot, "Assets", "Game", "Scenes"), { recursive: true });
  mkdirSync(join(projectRoot, "Logs"), { recursive: true });

  if (gitInit) {
    const git = spawnSync("git", ["init", projectRoot], { encoding: "utf8" });
    if (git.status !== 0) fail(`git init failed: ${git.stderr || git.stdout}`);
  }

  if (resolvePackages) {
    if (!unity) fail("--unity is required when package resolution is enabled");
    const log = join(projectRoot, "Logs", "bootstrap-resolve.log");
    const result = spawnSync(
      unity,
      ["-batchmode", "-nographics", "-quit", "-projectPath", projectRoot, "-logFile", log],
      { encoding: "utf8" },
    );
    if (result.status !== 0)
      fail(`Unity package resolution failed (exit ${result.status}); see ${log}`);
  }
  return { projectRoot, title, unity: unity ?? null, resolved: resolvePackages };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      args[key.slice(2)] = true;
    } else {
      args[key.slice(2)] = value;
      i += 1;
    }
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.target || !args.title) throw new Error("--target and --title are required");
    const result = bootstrapProject({
      target: args.target,
      title: args.title,
      unity: args.unity,
      resolvePackages: Boolean(args.unity) && !args["skip-resolve"],
      gitInit: Boolean(args["git-init"]),
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
