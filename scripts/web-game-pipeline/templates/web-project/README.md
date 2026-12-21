# {{TITLE}}

Universal web game scaffold: TypeScript strict + Vite + Three.js (WebGL2 baseline). No platform SDK is bound by default.

## Setup

```powershell
npm install
npx playwright install chromium
npm run dev
```

## Commands

- `npm run check` — typecheck + Vitest unit tests (`tests/unit`) + production build + `dist` bundle budget.
- `npm run test:e2e` — Playwright browser smoke that builds and serves `dist` via `vite preview`; writes `GameDesign/previews/web-start.png` and `web-collected.png`.
- `npm run format:check` / `npm run format` — Prettier.

## Asset pipeline

Shared free-only tools are in `Tools/GamePipeline/`:

```powershell
node Tools/GamePipeline/asset-broker.mjs search --source polyhaven --kind models --query "crate" --project . --limit 5
node Tools/GamePipeline/asset-broker.mjs fetch --source polyhaven --kind model --id <id> --dest public/assets/models/<Name> --dest-root public/assets --manifest GameDesign/asset-manifest.json --project .
node Tools/GamePipeline/generate-sprites.mjs --project . --out public/assets/sprites --manifest GameDesign/asset-manifest.json
node Tools/GamePipeline/check-assets.mjs --project . --manifest GameDesign/asset-manifest.json --style GameDesign/style-bible.json
node Tools/GamePipeline/check-visuals.mjs --dir GameDesign/previews --style GameDesign/style-bible.json --names web-start.png,web-collected.png
node Tools/GamePipeline/contact-sheet.mjs --dir GameDesign/previews --names web-start.png,web-collected.png --out GameDesign/previews/contact-sheet.png
node Tools/GamePipeline/license-report.mjs --manifest GameDesign/asset-manifest.json --out GameDesign/license-report.md
```

Agent instructions and stack live in `AGENTS.md` and `.agents/skills/threejs-game-production/`.
