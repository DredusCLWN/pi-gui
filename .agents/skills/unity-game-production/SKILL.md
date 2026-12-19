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
