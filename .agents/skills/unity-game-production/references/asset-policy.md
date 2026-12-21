# Asset policy for free Unity game slices

- Default downloaded licenses: `CC0-1.0`; `CC-BY-4.0` only with a non-empty `license.attribution`. Reject `Unknown`, `NC`, `ND`, and `SA` in this pipeline.
- Record for every downloaded asset: provider, URL, title, author, SPDX license, attribution (if required), SHA-256, bytes, and local path under `Assets/`.
- Record for every generated asset: generator tool/version, source script path, SHA-256, bytes, license `Project-Internal`, and a preview image for generated models.
- Allowed free sources with public APIs: Poly Haven (models, textures/materials, HDRI; CC0), ambientCG (materials, CC0), Kenney (CC0 ZIP packs via the site's signed download link). Sketchfab is optional and authenticated (`SKETCHFAB_API_TOKEN` from process env, CC0 filter only; never print or write it).
- Local download cache: CLI uses `Library/AssetCache` keyed by URL hash (`--cache` or `createAssetBroker({ cacheDir })` overrides). Cache hits still produce manifest entries with hashes of the actual extracted/downloaded files.
- Pak assets use `kind: "pack"` with the ZIP path in the manifest; extracted files stay under the destination folder inside `Assets/`.
- Manifest budgets are hard failures: model `triangles`, sprite `width`/`height`, texture/material/HDRI dimensions, WAV `seconds` (matched to the real WAV data), non-silent peak, and peak ceiling. Never overwrite an existing manifest id with a different hash; record a conflict and resolve it explicitly.
- Visual QA (`check-visuals.mjs`) requires non-empty distinct PNGs with minimum size, readable brightness, style palette coverage, no magenta/missing-shader pixels, and enough distinct colors. Compose previews with `contact-sheet.mjs` for human review.
- Not allowed: Unity Asset Store scraping, paid API providers, unlicensed internet images, generated assets without previews, missing attribution, or storing secrets in manifest/decisions/logs.
- The style bible is the visual authority; budget exceptions are failures unless explicitly recorded and justified.
- For stack projects (see `agent-stack.md`) the asset pipeline stays mandatory, but import/build rules follow the optimized stack: textures ≤2048/ETC2/Read-Write off, UI sprites in Sprite Atlas, meshes readable off + High compression, mono SFX/stereo music with Vorbis/streaming rules, and release proof via High-stripping WebGL. Generated WAV files are source assets; import/compression is part of Unity setup.
