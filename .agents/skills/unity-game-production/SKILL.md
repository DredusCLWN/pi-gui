---
name: unity-game-production
description: "Use when PIGUI creates or extends a Unity game: plan a vertical slice, find free CC0 assets, generate models/sprites/SFX/particles locally, import and wire them in Unity, and prove it with tests, screenshots, and a Windows build."
---

# Unity Game Production

Use this skill for agent-driven Unity game work where the result must stay free, reproducible, and reviewed instead of becoming generic AI slop.

## Order

1. Read the game brief and write/approve `GameDesign/style-bible.json` (palette, camera, budgets, license allowlist).
2. Search free sources first with `Tools/GamePipeline/asset-broker.mjs` (Poly Haven, ambientCG; optional Sketchfab with `SKETCHFAB_API_TOKEN`). Download only assets that pass the style and budget gates.
3. Generate what is missing:
   - hard-surface 3D with `npx -y sculta-3d@0.4.7 eval --strict --critique` (record version and script in the manifest);
   - 2D sprites with the local Aseprite MCP when available, otherwise deterministic `generate-sprites.mjs`;
   - SFX with deterministic `generate-sfx.mjs`;
   - particles as Unity prefabs using generated textures.
4. Register every asset in `GameDesign/asset-manifest.json` and run `check-assets.mjs` until it exits 0.
5. Use the existing `unity-mcp-skill` (CoplayDev MCP for Unity) to import assets, edit scripts/scenes, run EditMode/PlayMode tests, read console, and capture Game View evidence. If MCP tools are unavailable in the current session, use the checked-in Editor automation (`ArenaSceneBuilder.Build`, Unity batchmode) only as a documented fallback.
6. Prove behavior with real EditMode + PlayMode tests and clean console. Capture start/collected/win/lost screenshots from a real player or Editor Game View.
7. Build `StandaloneWindows64`; run the executable and verify exit 0/no exceptions.

## Keep the Editor open during local tests and builds

Use the official Unity MCP CLI against the already-open Editor instead of closing it or launching `Unity.exe -batchmode` on the same project:

```powershell
uvx --from mcpforunityserver==10.3.0 unity-mcp status
uvx --from mcpforunityserver==10.3.0 unity-mcp editor console --clear
uvx --from mcpforunityserver==10.3.0 unity-mcp editor tests --mode EditMode --async --failed-only
uvx --from mcpforunityserver==10.3.0 unity-mcp editor tests --mode PlayMode --async --failed-only
# read job_id from the output, then poll until resultState is Passed/Failed:
uvx --from mcpforunityserver==10.3.0 unity-mcp editor poll-test <job_id> --wait 90 --failed-only
uvx --from mcpforunityserver==10.3.0 unity-mcp editor console --type error --count 10
uvx --from mcpforunityserver==10.3.0 unity-mcp build run --target windows64 --output Builds/Windows/AgentArenaSlice.exe
uvx --from mcpforunityserver==10.3.0 unity-mcp build status <build-job-id>
```

Rules learned on this host:

- Wait until Unity finishes compiling/importing after script or asset edits before starting a test job. Editing while tests run triggers a domain reload and kills the PlayMode Test Runner (NullReference in `PlayModeRunTask`).
- PlayMode tests load `Arena` additively and unload only that scene in `[UnityTearDown]`; never replace the user's active scene with `LoadSceneMode.Single` in tests run from the open Editor.
- A failed PlayMode run can leave an `Assets/InitTestScene*.unity` asset. Close/unload it and remove the temporary file after the Editor returns to `Arena`.
- On this MCP v10.3.0 build, a live PlayMode run may leave `EditorSettings.enterPlayModeOptions = DisableDomainReload` persisted. After PlayMode, reset it while keeping the Editor open:
  `uvx --from mcpforunityserver==10.3.0 unity-mcp code execute -f Tools/GamePipeline/reset-editor-settings.cs`
  Do not restore project settings by hand-editing files under a running Editor; use `code execute -f`.
- Do not run `Unity.exe -batchmode -runTests` on the same project while its Editor is open. Batchmode is only for a separate clean clone or CI agent.
- Keep `runInBackground` at project baseline; `MCPForUnity` / Unity Test Framework must not leave persistent project-setting diffs after tests.

8. Review the diff for unused abstractions, secrets, license gaps, and unrelated edits; commit PIGUI and Unity workspace changes in focused checkpoints.

## Free-only rules

- No paid asset packs, subscriptions, or generation APIs.
- Never call Unity MCP `generate_model`, `generate_image`, or `generate_audio`; they require paid providers (`tripo`, `meshy`, `fal`, `openrouter`).
- Unity Asset Store is not an unattended source (no public API and manual/account constraints).
- Sketchfab downloads require a token from the process environment only; never write tokens or credentials into the repository, manifest, or logs.
- Read `references/asset-policy.md` before adding an asset source.

## Anti-slop gate

- One approved palette/camera/silhouette language; reject assets that clash even if they are free.
- Every downloaded/generated asset has provenance, license, SHA-256, and required attribution in the manifest.
- No missing materials, pink shaders, empty previews, placeholder art, clipped audio, or unreadable gameplay from the fixed camera.
- A real play-mode screenshot set is mandatory; unit tests alone do not prove visual quality.
- Keep the slice small: one arena, one player, one hazard, three pickups, four SFX, two particle prefabs. Add content only after the loop is verified.
