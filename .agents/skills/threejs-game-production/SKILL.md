---
name: threejs-game-production
description: "Use when PIGUI creates or extends a universal web game with TypeScript + Vite + Three.js: scaffold the project, reuse free CC0/deterministic asset automation, build a Three.js scene, and verify with unit, build, and Playwright browser checks."
---

# Three.js Game Production

Default stack for new universal web games. Read `references/agent-stack.md` and `references/asset-policy.md` before bootstrap or gameplay changes. Unity/Unity MCP is not used here; this is a separate browser runtime stack.

## Imported craft skills (Apache-2.0)

Selected upstream skills from `gamedev-skills/awesome-gamedev-agent-skills` @ `2edd54a2` are installed in `.agents/skills/` with mandatory PIGUI overrides in each `SKILL.md` (see `docs/third-party/awesome-gamedev-agent-skills/UPSTREAM.md`, `LICENSE`, `NOTICE` and `.agents/skills/THIRD_PARTY_NOTICES.md`).

- Use for Three.js work: `threejs-scene-setup`, `threejs-gltf-loading`, `threejs-materials-lighting` (adapted to our pinned `three 0.188.0`, Vite bundling, WebGL2 baseline and `GameLoop`).
- Shared craft/workflow: `web-game-playtest`, `game-loop`, `create-game-assets`, `shader-programming`, `audio-design`, `game-ui-ux`, `game-feel`, `input-systems`, `save-systems`, `camera-systems`, `game-visuals`, `game-docs`, `performance-optimization`.
- Priority: project `AGENTS.md` + this skill + `references/agent-stack.md` override any upstream advice in imported skills. Unity-only imported skills are not used in web projects; paid AI generation, FMOD/Wwise, new Input System, voice/dialogue are excluded. Do not edit the Noobik VS Monsters stack.

## Tool search triggers (when all skills are deferred)

If PIGUI exposes skills through `tool_search` / On demand, their descriptions are hidden from the system prompt. The project `AGENTS.md` must tell the model to call `tool_search("threejs game production")` or exact `tool_search("skill_threejs_game_production")`, load `skill_threejs_game_production`, and read `references/agent-stack.md`. Use the task triggers there for imported skills (`skill_web_game_playtest`, `skill_game_loop`, `skill_threejs_scene_setup`, `skill_threejs_gltf_loading`, `skill_threejs_materials_lighting`, `skill_create_game_assets`, `skill_shader_programming`, etc.). If `tool_search` misses, read `.agents/skills/<name>/SKILL.md` directly; if Manual only, use `/skill:<name>`.

## Start a new project

Run the web bootstrap from the PIGUI repository:

```powershell
node scripts/web-game-pipeline/bootstrap-web-game.mjs `
  --target "G:\Web Projects\MyGame" `
  --title "My Game" `
  --git-init
```

It creates a self-contained universal web project: TypeScript strict + Vite + Three.js (`WebGLRenderer` / WebGL2 baseline), Vitest unit tests, Playwright smoke test, `AGENTS.md`, `.agents/skills/threejs-game-production/`, `Tool`/`GameDesign` docs, shared `Tools/GamePipeline/` asset tools, and a small playable Three.js starter. It does not bind to Yandex Games/GamePush or any other platform SDK.

Then run `npm install` in the project (not during PIGUI self-tests), then:

```powershell
npm run dev          # local dev server
npm run check        # typecheck + vitest + production build + bundle budget check
npm run test:e2e     # Playwright smoke + screenshots into GameDesign/previews/
```

## Sources and style continuity

- Use the approved free sources catalog: `references/sources-catalog.md` — audio, UI/icons, fonts, references, shaders, VFX, 3D characters/animations, 2D, PBR textures and free tools. **Voice/dialogue sources are excluded.** Audacity is installed on the workstation for manual audio preparation; `https://sounds.spriters-resource.com/` is a user-approved, manual-only source (fan-ripped game audio, not CC0/CC-BY).
- When a style-matching asset is missing, follow `references/style-continuity.md`: style lock in `style-bible.json`, `GameDesign/asset-gaps.md`, and the rescue ladder **search → restyle/derive → generate in style → substitute/scope cut → explicit user-approved exception**. Never silently mix styles.

## Order

1. Read `AGENTS.md`, `references/agent-stack.md`, `references/asset-policy.md`, `references/sources-catalog.md`; write/approve `GameDesign/style-bible.json` (palette, camera, budgets, licenses; add `styleId`/`traits`/`gapPolicy` per `style-continuity.md` when producing assets).
2. Reuse free assets via `Tools/GamePipeline/asset-broker.mjs` with `--dest-root public/assets` (Poly Haven models/HDRI/textures, ambientCG materials, Kenney CC0 packs); generate missing sprites/SFX with `generate-sprites.mjs`/`generate-sfx.mjs` and 3D with Sculpta if needed.
3. Keep provenance in `GameDesign/asset-manifest.json`; run `check-assets.mjs`, `check-visuals.mjs`, `contact-sheet.mjs`, `license-report.mjs` from `Tools/GamePipeline/`.
4. Implement the game using the stack rules: strict TS, composition root `GameApp`, pure state modules, DOM/CSS HUD instead of a heavy framework, cached Three.js objects, zero per-frame allocations, clamped rAF delta, resize/visibility handling, explicit disposal, asset reuse/pooling.
5. Prove behavior with Vitest unit tests + Playwright browser smoke: no console/page errors, canvas visible, real click/keyboard interaction changes state, screenshots captured, production build checked by `check-web-build.mjs`.
6. Measure budgets on the production build in a real browser; record deviations in `GameDesign/decisions.md`. Never claim readiness from dev server or unit tests alone.
7. Review the diff for framework/platform drift, paid assets, secrets, unused dependencies, and unrelated edits; commit focused checkpoints.

## Keep browser runtime proof real

- Use `npm run test:e2e` (Playwright config starts `vite preview`, opens Chromium, captures `GameDesign/previews/web-start.png` and `web-collected.png`, asserts console errors empty and score changes after clicking the canvas).
- Do not replace the smoke test with a stubbed unit test; the rendered WebGL canvas and real DOM interaction must be exercised.
- If Playwright browsers are not installed, run `npx playwright install chromium` in the project as a deliberate setup step and report it; do not claim browser verification without it.
- No token/credential is ever written to the repo, manifest, or logs; free-only asset policy applies.

## Verification status of this scaffold

- Verified in PIGUI self-tests: bootstrap contract, strict TS semantic/syntax checks for the pure starter modules (`GameState`/`GameLoop`), shared asset tools (`generate-sprites`, `generate-sfx`, `check-assets`, `check-web-build`), and live CLI bootstrap + real Poly Haven fetch into `public/assets`.
- Not verified in PIGUI self-tests: `npm install`, `vite build`, and the Playwright Chromium run. The bootstrap intentionally does not install packages during self-tests, so browser runtime and production-bundle claims stay unverified until `npm install`, `npx playwright install chromium`, `npm run check`, and `npm run test:e2e` pass in the generated project.

## Free-only rules

No paid assets, subscriptions, or generation APIs. No Unity Asset Store scraping. Sketchfab stays optional/token-gated only via process env; never print tokens. Reuse the shared asset manifest/license/visual QA scripts.
