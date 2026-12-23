# Game Contracts & Intake Workflow

Every production game project keeps machine-readable contracts in `GameDesign/contracts.json` and a human-readable intake log in `GameDesign/intake.md` / `GameDesign/decisions.md`. The gate `Tools/GamePipeline/check-game-contracts.mjs` validates them together with `GameDesign/style-bible.json`, `GameDesign/asset-manifest.json`, source code, screenshots, `GameDesign/perf-report.json`, QA evidence and `ATTRIBUTION.md`.

## 1. Mandatory intake before TZ/code (ask the user)

Before writing the TZ, filling contracts, or implementing gameplay/UI/audio, the agent must ask the user and **wait for answers** about:

1. **Genre / theme / mood** — genre, setting/theme, mood, audience, visual tone, forbidden motifs (gore, humor, modern/sci-fi, etc.).
2. **Gameplay / screen-flow** — core player verbs, win/lose/restart, target session length, required states/screens (`menu`, `playing`, `paused`, `gameover`, `victory`, settings, etc.) and transitions.
3. **UI** — 2–3 reference screens (Game UI Database / Interface In Game etc; references only), font/icon/UI-kit preferences, must-have screens, forbidden UI clichés. The confirmed choice fills `style-bible.json -> uiContract`.
4. **Audio** — sound style/timbre, required cues (music, ambient, footsteps, actions, hurt, win/lose, UI), mute/volume expectations, licensing constraints.
5. **Scope / platform** — target devices/viewports, must-have features, stretch vs out-of-scope, explicit exceptions.

Record the user's answers in `GameDesign/contracts.json -> intake` (preferably by filling `GameDesign/intake-answers.json` with the explicit confirmation block and running `game:apply-intake`):

```json
{
  "askedTopics": ["genre", "theme", "mood", "gameplay", "screen-flow", "ui", "audio", "scope"],
  "userConfirmed": true,
  "summary": "User-confirmed summary of the answers...",
  "confirmation": {
    "confirmedByUser": true,
    "userQuote": "Exact quote of the user's confirmation",
    "confirmedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

Also log the questions/answers in `GameDesign/intake.md` and `GameDesign/decisions.md`. Never invent the user's answers; do not start implementation until `userConfirmed` is true and the user's intake approval is recorded in `GameDesign/decisions.md`. `apply-intake` does **not** set confirmation by itself: without `confirmation.confirmedByUser: true`, a non-empty `userQuote` and `confirmedAt`, it refuses and leaves `userConfirmed` false. The gate also requires the quote to appear in `decisions.md`. Small implementation defaults can be chosen only after the intake topics are answered.

## 2. Contract sections in `GameDesign/contracts.json`

- **gameplay** — `title`, `coreVerbs` (≥2), `states` (must include `menu`, `playing`, `gameover`), `transitions` (valid states + trigger; every declared state must be reachable from `menu`), `winCondition`, `loseCondition`, `restart`, `targetSessionSeconds > 0`, and `verifyFlows` (web: real browser flows `{ id, expectPhase, actions: [{type: click|key|waitFor|wait, ...}], expectText? }`; every declared state except `menu` must appear as `expectPhase`, plus a restart flow with `restart: true` or id containing `restart`). `game:verify` executes each flow in a fresh Chromium page and checks rendered phase + `expectText`.
- **audio** — `autoplayUnlock: true`, `volumeControls` includes `master`/`music`/`sfx`, `cues: [{ id, intent, assetId, bus: music|sfx|ui|ambient, loop }]`. Every cue must reference a non-placeholder `audio` asset in the manifest and appear in source/AudioService; real downloaded audio is required by the production asset gate. Test gesture unlock, mute/volume persistence.
- **copy** — `language`, `title` (matches `style-bible.title`), `tone`, `requiredStrings` for `menu`/`win`/`lose`/`controls`/`credits` (each string must be rendered in `src/` or `index.html`; additionally `win`/`lose`/`credits` strings must be asserted in a `gameplay.verifyFlows` `expectText` and are checked in rendered DOM by `game:verify`), `forbidden` strings (default `TODO`, `lorem ipsum`, `{{TITLE}}`). No placeholder copy or banned strings in UI/README.
- **feel** — `events: [{ id, feedback: ["sfx:<cueId>", "vfx:..."], reducedMotion }]`. Every event must be referenced in gameplay code, include an `sfx` cue and a second channel, and define a reduced-motion fallback.
- **save** — `version`, `storage`, `key` (must appear in source), `fields` (non-empty object), `reset: true`, `migration`, `corruptionFallback`. Unit/e2e tests cover corruption fallback, reset and reload persistence.
- **controls** — `devices`, `inputMap` (`action`/`keys`), `focusManagement`, `touchTargetPx >= 44`, `viewports` (desktop + mobile), `reducedMotion: true`. E2E covers keyboard-only navigation, focus/Escape behavior, and viewport screenshots.
- **perfQa** — `browser`, numeric `metrics` (`frameMs`, `heapMB`, `drawCalls`, `triangles`, `initialBundleBytes`), `buildDir` (optional; defaults to `dist/`, `Builds/WebGL/`, `Build/WebGL/`, `build/`, or `Build/`), `screenshots` (≥2 real rendered PNG files under `GameDesign/previews/`, at least 64x64), `perfReport` (JSON with `avgFrameMs`, `drawCalls`, `triangles`, `heapMB`, `initialBundleBytes` and the 64-char `buildHash` matching the current build; draw calls/triangles/heap must fit contract; frame overage requires `deviationReason` recorded/approved in `GameDesign/decisions.md`), `verifyReport` (`GameDesign/verify-report.json` for web, with `ok: true`, empty `failures` and matching `buildHash`), and `evidence` (`GameDesign/qa-evidence.md` with commands/results/screenshots/unverified limits; written by `gameflow final` with `Final gate status: PASS|FAIL`). The gate measures the actual startup bundle bytes on disk against `initialBundleBytes`.
- **attribution** — `file` exists and contains `license.attribution` for every non-CC0 asset in the manifest; `includeInCredits: true`.

Existing contracts also remain required: `style-bible.json` style/theme/genre/mood/motifs, `uiContract`, `assetPolicy`, `anchors`, production asset/search evidence and UI contract (`check-production-assets.mjs`, `check-ui-contract.mjs`).

## 3. Local-model workflow and gates

For local models do not read every reference at once. Run:

```powershell
npm run game:status        # current phase and missing items
npm run game:next          # ONE next phase/action
npm run game:apply-intake  # after filling GameDesign/intake-answers.json
npm run game:gate <phase>  # intake | style | assets | gameplay | ui | evidence | final
npm run game:capture       # real Playwright previews + captures.json + perf-report.json (with buildHash)
npm run game:verify        # runs gameplay.verifyFlows, rendered copy, volume controls, audio unlock, focus/viewports/reduced-motion
npm run game:checkpoint -- "phase: message"
npm run game:final         # ONLY completion proof (also check:final)
```

`game:final` requires `package.json` scripts `check`, `game:capture`, `game:verify` and all pipeline tools; it runs dev check, license/ATTRIBUTION generation, Playwright capture/verify, asset/UI/contract gates and the git final state. Missing scripts are a hard failure (not skipped). Completion for a project with `GameDesign/contracts.json` requires a fresh successful `game:final`; `npm run check`, `typecheck`, or `test:e2e` alone are not final evidence. Reference-only files live in `GameDesign/references/` and can never be style anchors. UI previews are accepted only with a matching `GameDesign/captures.json` sidecar from `game:capture` whose `buildHash` matches the current `dist` build; stale sidecar/perf/verify reports are rejected.

Unity projects use the same `node Tools/GamePipeline/gameflow.mjs status|next|gate|apply-intake|checkpoint|final` commands; gameplay/PlayMode proof still runs through live `unity-mcp`.

The gate fails unconfirmed intake, invalid/empty sections, unknown states/transitions, placeholder/unknown audio cues, missing copy strings or banned placeholders, unmapped feel events, unused save keys, touch targets below 44px, missing screenshots/perf report/evidence, over-budget metrics without a documented deviation, and missing non-CC0 attribution. Gates are a minimum bar — screenshots, audio and gameplay still need human review for taste and fun.
