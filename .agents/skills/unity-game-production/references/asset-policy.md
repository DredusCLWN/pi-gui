# Asset policy for free Unity game slices

- Default downloaded licenses: `CC0-1.0`; `CC-BY-4.0` only with a non-empty `license.attribution`. Reject `Unknown`, `NC`, `ND`, and `SA` in this pipeline.
- Record for every downloaded asset: provider, URL, title, author, SPDX license, attribution (if required), SHA-256, bytes, and local path under `Assets/`.
- Record for every generated asset: generator tool/version, source script path, SHA-256, bytes, license `Project-Internal`, and a preview image for generated models.
- Allowed free sources with public APIs: Poly Haven (models/textures/HDRI, CC0), ambientCG (materials, CC0). Sketchfab is optional and authenticated (`SKETCHFAB_API_TOKEN` from process env, CC0 filter only).
- Not allowed: Unity Asset Store scraping, paid API providers, unlicensed internet images, generated assets without previews, or storing secrets in manifest/decisions.
- Never overwrite an existing manifest id with a different hash; record a conflict and resolve it explicitly.
- The style bible is the visual authority; BUDGET limits are hard failures when exceeded or unexplained.
