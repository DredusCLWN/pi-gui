# Asset policy for universal Three.js web games

- Default downloaded licenses: `CC0-1.0`; `CC-BY-4.0` only with non-empty `license.attribution`. Reject `Unknown`, `NC`, `ND`, and `SA` in this pipeline.
- Record every downloaded asset in `GameDesign/asset-manifest.json`: provider, URL, title, author, SPDX license, attribution (if required), SHA-256, bytes, local path under `public/assets/`.
- Record every generated asset: generator tool/version, source script, SHA-256, bytes, `Project-Internal`, and a preview where applicable.
- Allowed free sources with public APIs: Poly Haven (models, textures/materials, HDRI), ambientCG (materials), Kenney (CC0 ZIP packs). Sketchfab is optional and authenticated (`SKETCHFAB_API_TOKEN` from process env only, CC0 filter only; never print or store the token).
- The asset broker stores downloads under `--dest-root public/assets` for web projects; local download cache is `Library/AssetCache` by default (`--cache` overrides).
- Web-specific import rules: model triangles within `style.budgets.modelTriangles`; textures ≤2048 and within `style.budgets.textureSize`; compressed formats (WebP/KTX2/GLB) are preferred for runtime, originals may stay in the manifest; audio WAV sources pass `check-assets` duration/peak/silence gates and are converted to OGG/Opus when appropriate.
- Visual QA (`check-visuals.mjs`) requires distinct non-empty PNG previews in the style palette with readable brightness and no magenta/missing-texture pixels; `contact-sheet.mjs` composes them for human review; `license-report.mjs` records downloaded obligations and generated provenance.
- Keep runtime assets under `public/assets/` or Vite imports; never depend on paid CDNs/asset services; never bundle secrets/tokens; do not ship huge CC0 packs that exceed the `dist`/memory budgets without explicit approval recorded in `GameDesign/decisions.md`.
- The style bible is the visual authority. Placeholder art, unlicensed internet images, and assets without provenance do not ship.
