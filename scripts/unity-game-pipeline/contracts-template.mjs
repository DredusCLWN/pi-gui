export function createIntakeAnswersTemplate() {
  return {
    title: "",
    genre: "",
    theme: "",
    mood: "",
    gameplay: "",
    screenFlow: "",
    ui: "",
    audio: "",
    scope: "",
    summary: "",
    motifs: { allowed: [], forbidden: [] },
  };
}

export const REFERENCES_README = `# References (reference-only)

Store local reference screenshots/thumbnails here with their source, title and concrete takeaway in \`style-bible.json -> uiContract.references\`. Do not put reference-only images into \`GameDesign/previews/style-anchors/\` and do not ship large videos in the repo.
`;

export function createContractsTemplate() {
  return {
    version: 1,
    intake: {
      askedTopics: [],
      userConfirmed: false,
      summary: "",
    },
    gameplay: {
      title: "",
      coreVerbs: [],
      states: ["menu", "playing", "paused", "gameover", "victory"],
      transitions: [],
      winCondition: "",
      loseCondition: "",
      restart: "",
      targetSessionSeconds: 0,
    },
    audio: {
      autoplayUnlock: true,
      volumeControls: ["master", "music", "sfx"],
      cues: [],
    },
    copy: {
      language: "",
      title: "",
      tone: "",
      requiredStrings: { menu: [], win: [], lose: [], controls: [], credits: [] },
      forbidden: ["TODO", "lorem ipsum", "{{TITLE}}"],
    },
    feel: {
      events: [],
    },
    save: {
      version: 1,
      storage: "",
      key: "",
      fields: {},
      reset: true,
      migration: "",
      corruptionFallback: "",
    },
    controls: {
      devices: [],
      inputMap: [],
      focusManagement: "",
      touchTargetPx: 44,
      viewports: [
        { width: 1280, height: 720 },
        { width: 390, height: 844 },
      ],
      reducedMotion: true,
    },
    perfQa: {
      browser: "Chromium",
      metrics: {
        frameMs: 14,
        heapMB: 256,
        drawCalls: 150,
        triangles: 500000,
        initialBundleBytes: 5242880,
      },
      screenshots: [],
      perfReport: "GameDesign/perf-report.json",
      evidence: "GameDesign/qa-evidence.md",
    },
    attribution: {
      file: "ATTRIBUTION.md",
      includeInCredits: true,
    },
  };
}

export const INTAKE_TEMPLATE = `# Intake Questions — ask the user BEFORE TZ/code

Do not write TZ, contracts, or gameplay/UI/audio code until the user answers these questions and confirms the summary. Fill \`GameDesign/intake-answers.json\` and run \`npm run game:apply-intake\` (or \`node Tools/GamePipeline/gameflow.mjs apply-intake\`); it records confirmed answers in \`GameDesign/contracts.json -> intake\` (\`askedTopics\` must include \`genre\`, \`theme\`, \`mood\`, \`gameplay\`, \`screen-flow\`, \`ui\`, \`audio\`, \`scope\`; \`userConfirmed: true\`; \`summary\`), updates style theme/genre/mood and writes approval to \`GameDesign/decisions.md\`.

1. **Genre / theme / mood**: what genre, setting/theme, mood, target audience and visual tone? What is out of bounds (motifs, gore, humor, modern/sci-fi elements)?
2. **Gameplay / screen-flow**: what are the core player verbs, win/lose conditions, restart behavior, target session length, required states/screens (menu, playing, pause, gameover, victory, settings, etc.) and how do they transition?
3. **UI**: show/ask for 2–3 reference screens (Game UI Database / Interface In Game etc), preferred font/icon/UI-kit feel, layout/HUD needs, must-have screens and forbidden UI clichés. User choice fills \`style-bible.json -> uiContract\`.
4. **Audio**: what sound style/timbre, required cues (music/ambient/footsteps/actions/hurt/win/lose/UI), mute/volume expectations and licensing constraints?
5. **Scope / platforms**: target devices/viewports, must-have features, stretch vs out-of-scope, and any explicit exceptions.

After answers are confirmed, fill every section of \`GameDesign/contracts.json\` (gameplay, audio cues, copy, feel, save, controls/accessibility, perfQa evidence, attribution), put reference-only files in \`GameDesign/references/\` (never style-anchors), and run \`npm run game:next\` / \`npm run game:final\` (or \`node Tools/GamePipeline/gameflow.mjs final\`). The final gate runs real Playwright capture/verify (\`captures.json\` sidecar + \`perf-report.json\`), all contract/asset/UI gates and git state; partial \`npm run check\` is not completion evidence.
`;

export const ATTRIBUTION_TEMPLATE = `# Attribution

List every non-CC0 asset from \`GameDesign/asset-manifest.json\` with its required \`license.attribution\` text (CC-BY, OFL, MIT, ISC, Apache, etc.) and keep this file in sync with \`GameDesign/license-report.md\` and the in-game credits.
`;

export const QA_EVIDENCE_TEMPLATE = `# QA Evidence

Fill after real browser/device verification: test commands and results (\`npm run check\`, \`npm run test:e2e\`, \`npm run check:final\` or Unity MCP test/build jobs), screenshots (menu, HUD, gameplay, win/lose, UI), performance numbers, and unverified limitations. Do not claim readiness without fresh evidence in \`GameDesign/perf-report.json\` and \`GameDesign/previews/\`.
`;
