import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { bootstrapProject } from "../bootstrap-unity-project.mjs";

test("bootstrap creates a self-contained Unity project with pinned packages and starter modules", () => {
  const root = mkdtempSync(join(tmpdir(), "pigui-bootstrap-"));
  const target = join(root, "My Game");
  try {
    const result = bootstrapProject({
      target,
      title: "My Game",
      resolvePackages: false,
      gitInit: false,
    });
    assert.equal(result.projectRoot, target);
    assert.match(result.nextStep, /Start or restart the agent session from/);
    assert.match(readFileSync(join(target, ".gitignore"), "utf8"), /^\.pi\/$/m);
    assert.match(
      readFileSync(join(target, "ProjectSettings/ProjectVersion.txt"), "utf8"),
      /6000\.3\.24f1/,
    );
    const settings = readFileSync(join(target, "ProjectSettings/ProjectSettings.asset"), "utf8");
    assert.match(settings, /^  productName: My Game$/m);
    assert.match(settings, /^  companyName: PIGUI$/m);
    assert.match(settings, /^  activeInputHandler: 0$/m);
    const manifest = JSON.parse(readFileSync(join(target, "Packages/manifest.json"), "utf8"));
    assert.match(
      manifest.dependencies["com.coplaydev.unity-mcp"],
      /CoplayDev\/unity-mcp\.git\?path=\/MCPForUnity#v10\.3\.0/,
    );
    assert.match(manifest.dependencies["com.atteneder.gltfast"], /6\.20\.0/);
    assert.equal(manifest.dependencies["com.unity.inputsystem"], undefined);
    assert.equal(manifest.dependencies["com.unity.render-pipelines.universal"], "17.3.0");
    assert.equal(manifest.dependencies["com.unity.ugui"], "2.0.0");
    assert.equal(manifest.dependencies["com.unity.test-framework"], "1.6.0");
    assert.match(
      manifest.dependencies["jp.hadashikick.vcontainer"],
      /VContainer\.git\?path=VContainer\/Assets\/VContainer#1\.19\.0/,
    );
    for (const [name, pin] of [
      ["com.annulusgames.lit-motion", "LitMotion#v2.0.2"],
      ["com.coffee.ui-particle", "ParticleEffectForUGUI.git#4.13.0"],
      ["com.cysharp.unitask", "UniTask#2.5.11"],
      ["com.cysharp.zstring", "ZString.git?path=src/ZString.Unity/Assets/Scripts/ZString#2.6.0"],
      ["com.cysharp.memorypack", "MemoryPack.Unity#1.21.4"],
      ["com.github-glitchenzo.nugetforunity", "NuGetForUnity#v4.5.0"],
    ]) {
      assert.ok(manifest.dependencies[name]?.includes(pin), `stack pin ${name} -> ${pin}`);
    }
    assert.equal("com.unity.inputsystem" in manifest.dependencies, false);
    assert.ok(existsSync(join(target, "Tools/unity-cli.ps1")), "CLI wrapper copied");
    assert.ok(existsSync(join(target, "docs/unity-cli.md")), "CLI doc copied");
    assert.ok(
      existsSync(join(target, ".agents/skills/unity-game-production/references/agent-workbook.md")),
      "agent workbook copied with the skill",
    );
    assert.ok(existsSync(join(target, "Assets/link.xml")), "link.xml copied from starter");
    const linkXml = readFileSync(join(target, "Assets/link.xml"), "utf8");
    assert.doesNotMatch(linkXml, /Unity\.InputSystem/);
    assert.match(linkXml, /VContainer/);
    assert.ok(existsSync(join(target, "Assets/Game/GameKit/Editor/StackSetup.cs")));
    const stackSetup = readFileSync(
      join(target, "Assets/Game/GameKit/Editor/StackSetup.cs"),
      "utf8",
    );
    assert.match(stackSetup, /SetActiveInputHandler\(0\)/);
    assert.match(
      readFileSync(join(target, "GameDesign/decisions.md"), "utf8"),
      /## Intake approval/,
    );
    assert.match(readFileSync(join(target, "AGENTS.md"), "utf8"), /GameKit\.IGameInput/);
    const inputManager = readFileSync(join(target, "ProjectSettings/InputManager.asset"), "utf8");
    assert.match(inputManager, /^    m_Name: Pad Look X$/m);
    assert.match(inputManager, /^    m_Name: Pad Look Y$/m);
    assert.match(inputManager, /^    m_Name: Pad Fire$/m);
    assert.match(inputManager, /^    m_Name: Pad Aim$/m);
    assert.match(inputManager, /^    m_Name: Pad Reload$/m);
    assert.match(inputManager, /^    m_Name: Pad Interact$/m);
    assert.match(inputManager, /^    m_Name: Pad Jump$/m);
    assert.match(inputManager, /^    m_Name: Pad Sprint$/m);
    assert.match(inputManager, /^    m_Name: Horizontal$/m);
    assert.match(inputManager, /^    m_Name: Mouse X$/m);
    assert.match(
      readFileSync(join(target, "ProjectSettings/EditorBuildSettings.asset"), "utf8"),
      /m_Scenes: \[\]/,
    );
    assert.ok(existsSync(join(target, ".agents/skills/unity-game-production/SKILL.md")));
    assert.ok(
      existsSync(join(target, ".agents/skills/unity-game-production/references/agent-stack.md")),
    );
    assert.ok(
      existsSync(join(target, ".agents/skills/unity-game-production/references/contracts.md")),
    );
    assert.ok(existsSync(join(target, ".agents/skills/game-loop/SKILL.md")));
    assert.ok(existsSync(join(target, ".agents/skills/unity-animation/SKILL.md")));
    assert.equal(existsSync(join(target, ".agents/skills/threejs-scene-setup/SKILL.md")), false);
    assert.ok(existsSync(join(target, ".agents/skills/THIRD_PARTY_NOTICES.md")));
    assert.ok(existsSync(join(target, "docs/third-party/awesome-gamedev-agent-skills/LICENSE")));
    assert.ok(existsSync(join(target, "docs/third-party/awesome-gamedev-agent-skills/NOTICE")));
    const agents = readFileSync(join(target, "AGENTS.md"), "utf8");
    assert.match(agents, /agent-stack\.md/);
    assert.match(agents, /WebGL/);
    assert.match(readFileSync(join(target, "GameDesign/decisions.md"), "utf8"), /agent-stack\.md/);
    assert.match(
      agents,
      /tool_search\("skill_unity_game_production"\)|skill_unity_game_production/,
    );
    assert.match(agents, /skill_unity_build_size/);
    assert.match(agents, /skill_unity_mcp_orchestrator/);
    assert.match(agents, /read \.agents\/skills\/<name>\/SKILL\.md/);
    assert.match(agents, /check-production-assets/);
    assert.match(agents, /placeholder/i);
    assert.match(agents, /asset-gaps\.md/);
    assert.match(agents, /uiContract/);
    assert.match(agents, /check-ui-contract/);
    assert.match(agents, /Game UI Database/);
    assert.match(agents, /system font/i);
    assert.match(agents, /GameDesign\/contracts\.json/);
    assert.match(agents, /GameDesign\/intake\.md/);
    assert.match(agents, /ask the user/i);
    assert.match(agents, /check-game-contracts/);
    assert.match(agents, /screen-flow/);
    assert.match(agents, /userConfirmed/);
    assert.match(agents, /gameflow\.mjs/);
    assert.match(agents, /GameDesign\/references/);
    assert.ok(existsSync(join(target, "GameDesign/asset-gaps.md")));
    assert.ok(existsSync(join(target, ".agents/skills/unity-mcp-skill/SKILL.md")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/asset-broker.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-production-assets.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-ui-contract.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-game-contracts.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/gameflow.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/game-capture.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/game-verify.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/register-asset.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/convert-audio.py")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-visuals.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/reset-editor-settings.cs")));
    assert.ok(existsSync(join(target, "Assets/Game/GameKit/Runtime/GameProgress.cs")));
    assert.ok(existsSync(join(target, "Assets/Game/GameKit/Runtime/GameSettings.cs")));
    for (const file of [
      "Assets/Game/GameKit/Runtime/IGameInput.cs",
      "Assets/Game/GameKit/Runtime/LegacyGameInput.cs",
      "Assets/Game/GameKit/Runtime/GameInputAction.cs",
      "Assets/Game/GameKit/Runtime/ILegacyInputSource.cs",
      "Assets/Game/GameKit/Runtime/UnityLegacyInputSource.cs",
      "Assets/Game/GameKit/Runtime/ApplicationEntryPoint.cs",
      "Assets/Game/GameKit/Runtime/ProjectLifetimeScope.cs",
      "Assets/Game/GameKit/Runtime/SceneLifetimeScope.cs",
      "Assets/Game/GameKit/Tests/EditMode/GameInputTests.cs",
    ]) {
      assert.ok(existsSync(join(target, file)), `starter file ${file}`);
    }
    const listFiles = (dir) =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        return entry.isDirectory() ? listFiles(full) : [full];
      });
    const starterCode = listFiles(join(target, "Assets/Game/GameKit"))
      .filter((path) => path.endsWith(".cs") || path.endsWith(".asmdef"))
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    assert.doesNotMatch(starterCode, /UnityEngine\.InputSystem|\bInputAction\b|\bPlayerInput\b/);
    assert.match(
      readFileSync(join(target, "Assets/Game/GameKit/Runtime/GameKit.Runtime.asmdef"), "utf8"),
      /"VContainer"/,
    );
    assert.ok(existsSync(join(target, "Assets/Game/GameKit/Editor/GameBuild.cs")));
    assert.ok(existsSync(join(target, "Assets/Game/GameKit/Tests/EditMode/GameProgressTests.cs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-unity-evidence.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/game-platform.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-audio-contract.mjs")));
    assert.ok(existsSync(join(target, "Tools/GamePipeline/check-ui-coherence.mjs")));
    assert.ok(existsSync(join(target, "GameDesign/unity-evidence.json")));
    assert.equal(
      JSON.parse(readFileSync(join(target, "GameDesign/intake-answers.json"), "utf8")).confirmation
        .confirmedByUser,
      false,
    );
    assert.equal(existsSync(join(target, "Tools/GamePipeline/templates")), false);
    assert.equal(existsSync(join(target, "Tools/GamePipeline/bootstrap-unity-project.mjs")), false);
    const style = JSON.parse(readFileSync(join(target, "GameDesign/style-bible.json"), "utf8"));
    assert.equal(style.title, "My Game");
    assert.equal(style.assetPolicy.requireExternalResources, true);
    assert.equal(style.assetPolicy.requireFitMetadata, true);
    assert.equal(style.theme, "");
    assert.equal(style.genre, "");
    assert.equal(style.mood, "");
    assert.deepEqual(style.motifs, { allowed: [], forbidden: [] });
    assert.deepEqual(style.uiContract.references, []);
    assert.equal(style.uiContract.fontAsset, "");
    assert.ok(style.uiContract.forbidden.includes("system-font"));
    assert.equal(style.assetPolicy.requireUiContract, true);
    assert.ok(style.assetPolicy.requiredDownloadedKinds.includes("font"));
    assert.deepEqual(style.anchors, []);
    assert.ok(existsSync(join(target, "GameDesign/contracts.json")));
    assert.ok(existsSync(join(target, "GameDesign/intake.md")));
    assert.ok(existsSync(join(target, "GameDesign/intake-answers.json")));
    assert.ok(existsSync(join(target, "GameDesign/qa-evidence.md")));
    assert.ok(existsSync(join(target, "GameDesign/references/README.md")));
    assert.ok(existsSync(join(target, "ATTRIBUTION.md")));
    const contracts = JSON.parse(readFileSync(join(target, "GameDesign/contracts.json"), "utf8"));
    assert.equal(contracts.version, 1);
    assert.equal(contracts.intake.userConfirmed, false);
    const intake = readFileSync(join(target, "GameDesign/intake.md"), "utf8");
    assert.match(intake, /Gameplay/);
    assert.match(intake, /UI/);
    assert.match(intake, /Audio|audio/);
    assert.match(intake, /screen-flow|screen flow/i);
    const gaps = readFileSync(join(target, "GameDesign/asset-gaps.md"), "utf8");
    assert.match(gaps, /Ограничения стиля \/ тематики \/ жанра/);
    assert.match(agents, /style.*theme.*genre/i);
    assert.match(agents, /fit metadata|fit \{style, theme, genre\}/i);
    assert.deepEqual(
      JSON.parse(readFileSync(join(target, "GameDesign/asset-manifest.json"), "utf8")),
      {
        version: 1,
        assets: [],
      },
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("unity bootstrap preserves planning files with allowPlanning", () => {
  const root = mkdtempSync(join(tmpdir(), "pigui-unity-planning-"));
  const target = join(root, "Planned Unity");
  try {
    mkdirSync(join(target, "GameDesign/references"), { recursive: true });
    writeFileSync(join(target, "GameDesign/TZ.md"), "# Unity TZ\n");
    assert.throws(
      () => bootstrapProject({ target, title: "Planned Unity", allowPlanning: false }),
      /allow-planning/,
    );
    bootstrapProject({ target, title: "Planned Unity", allowPlanning: true });
    assert.equal(readFileSync(join(target, "GameDesign/TZ.md"), "utf8"), "# Unity TZ\n");
    assert.ok(existsSync(join(target, "Tools/GamePipeline/gameflow.mjs")));
    assert.ok(existsSync(join(target, "GameDesign/intake-answers.json")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("bootstrap refuses a non-empty target and missing required args", () => {
  const root = mkdtempSync(join(tmpdir(), "pigui-bootstrap-busy-"));
  try {
    assert.throws(
      () => bootstrapProject({ target: join(root, "x"), title: "", resolvePackages: false }),
      /title is required/,
    );
    bootstrapProject({ target: join(root, "ok"), title: "Ok", resolvePackages: false });
    const nested = join(root, "ok");
    assert.throws(
      () => bootstrapProject({ target: nested, title: "Again", resolvePackages: false }),
      /not empty/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
