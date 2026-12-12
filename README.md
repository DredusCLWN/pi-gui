<div align="center">

# pi-gui

**A local-first desktop coding agent, powered by Pi.**

Work with your model. Inspect every tool call. Review changes in the same workspace.

[English](./README.md) · [Русский](./README.ru.md)

[![Release](https://img.shields.io/github/v/release/DredusCLWN/pi-gui?style=flat-square&label=release)](https://github.com/DredusCLWN/pi-gui/releases)
[![CI](https://github.com/DredusCLWN/pi-gui/actions/workflows/ci.yml/badge.svg)](https://github.com/DredusCLWN/pi-gui/actions/workflows/ci.yml)
[![Windows x64](https://img.shields.io/badge/Windows-x64-0078D4?style=flat-square)](#getting-started)
[![MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

[Download](https://github.com/DredusCLWN/pi-gui/releases) · [Features](#features) · [Measurements](#benchmarks) · [Build from source](#from-source) · [Issues](https://github.com/DredusCLWN/pi-gui/issues)

</div>

![An agent edits code, runs tests, and opens the diff for review](./apps/website/public/media/hero.gif)

<sub>Desktop workflow demo inherited from upstream pi-gui. Appearance and available features vary by build. [Full-quality video](./apps/website/public/media/hero.mp4).</sub>

## Your coding workflow, in one window

pi-gui brings conversations, code, tests, diffs, files and terminals into one desktop workspace. Pi supplies the agent runtime and native session history; this fork adds workflows focused on local models, bounded tool output, verification and explicit permissions.

Use a local OpenAI-compatible backend or connect a supported cloud provider. Choose the model and thinking level per thread, work in your checkout or an optional Git worktree, and inspect what the agent actually did.

<a id="features"></a>

## What the agent can do

| Work                                                                                                                               | Stay in control                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Read, search and edit code.** Project search, file tools and real shell commands.                                                | **Inspect the evidence.** Tool inputs and outputs, verification checklists and recovery hints for local-model workflows.  |
| **Run tasks side by side.** Separate threads, optional worktrees and explicitly delegated child threads.                           | **Review the changes.** Compare working changes, branches or turns; stage hunks and send line comments back to the agent. |
| **Work with images.** Attach screenshots to vision models; use an on-demand OCR/vision helper for text-only setups on Windows x64. | **Choose permissions.** Ask permission, workspace sandbox or explicit host access; stop a run from the UI.                |

### Built for day-to-day work

- **Native Pi history:** persistent sessions, fork, rewind and session-tree navigation.
- **A complete workbench:** file tree and editor, terminal tabs, Review, localhost preview and extension views.
- **A practical composer:** file mentions, image paste/drop, screenshot annotation, queued follow-ups and steering.
- **Readable answers:** Markdown, syntax-highlighted code and mathematical formulas.
- **Reusable context:** project instructions, path-scoped rules, evidence-linked project notes, skills and MCP tools.
- **Background workflows:** scheduled tasks while the app is running, notifications and optional local activity history.
- **Windows computer use:** approved window interaction, with visible controls and Stop/Escape revocation.

<details>
<summary><strong>See the Review and terminal workbench</strong></summary>

### Keep projects and threads close

![Projects and threads in the sidebar](./apps/website/public/media/threads.webp)

### Review alongside the conversation

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./apps/website/public/media/review-dark.webp">
  <img src="./apps/website/public/media/review-light.webp" alt="Review panel with changed files and an inline diff" width="900">
</picture>

### Keep a real terminal next to the task

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./apps/website/public/media/terminal-dark.webp">
  <img src="./apps/website/public/media/terminal-light.webp" alt="Integrated terminal alongside an agent thread" width="900">
</picture>

### Reach commands from the keyboard

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./apps/website/public/media/palette-dark.webp">
  <img src="./apps/website/public/media/palette-light.webp" alt="Command palette with searchable application actions" width="900">
</picture>

These interface examples come from upstream pi-gui.

</details>

<a id="benchmarks"></a>

## Measurements, with the conditions attached

These are **self-reported local development measurements recorded on 2026-12-12**, not a benchmark of every model or a performance promise for released binaries. The tool tests and the client comparison are separate experiments.

### Tool performance

Lower is better. These rows compare measured revisions of pi-gui, not pi-gui against another client.

| Scenario                                  |      Before |       After | Reduction |
| ----------------------------------------- | ----------: | ----------: | --------: |
| Warm index refresh, 4,000 files — p50     |   805.30 ms |   322.52 ms |     60.0% |
| Search with no matches, 4,000 files — p50 | 3,933.87 ms | 1,393.02 ms |     64.6% |
| Cold index, Node — median                 | 2,751.65 ms | 1,257.26 ms |     54.3% |
| Cold index, Electron — median             | 2,072.85 ms | 1,098.23 ms |     47.0% |

<details>
<summary>Tool measurement method and limits</summary>

- Windows, Pi SDK 1.4.0; Node 24 CLI and Electron 37.10.3 / Node 22 host tests.
- Warm rows: five warm-ups and 30 measured calls per variant, real registered tools and fixed path/line oracles.
- Cold rows: five independent processes per variant. Node used 4,000 files; the Electron index microbenchmark used 3,999 files and no BrowserWindow. Separate real Electron UI checks covered search, responsiveness, Stop and the next call.
- “Cold” means a new index. The operating-system cache was not cleared.
- Cold-read comparisons start from an already optimized revision. The four percentages are not additive and do not share one baseline.
- Large projects can return explicitly partial coverage. A five-second literal fallback does not guarantee a complete search of 20,000 files; narrowing the path or using grep may still be necessary.

</details>

### Same-model comparison: pi-gui and OpenCode

Historical **R9** development run: six coding tasks, two trials each, per client. Both used `qwen4-35b-a3b-ud-q6_k_xl` on the same Strata backend.

| Main-trial aggregate                                    |  pi-gui |  OpenCode |
| ------------------------------------------------------- | ------: | --------: |
| Registered tokens, including cached input and reasoning | 628,851 | 1,425,332 |
| Total elapsed time, including failed trials             | 268.7 s | 1,007.6 s |
| Runs accepted by the same strengthened checks           | 10 / 12 |    8 / 12 |

In this particular run, pi-gui recorded **55.9% fewer tokens** and **73.3% less elapsed time**. Both clients had unsuccessful trials.

<details>
<summary>Comparison method, tradeoffs and usage gaps</summary>

- Same model/backend and fixed task fixtures; temperature 0, top_p 1, reasoning effort high, max_tokens 8,192. Client context limit 131,072; server context 262,144, DFlash2/spec 6.
- Tasks covered a discount bug, README/API consistency, a checkout race, path traversal, migration/backup and a false CSV bug. Clients retained their own prompts, tools and runtime policies.
- Main aggregates above exclude the additional clarified and anonymous controls. Failed main trials are included; one OpenCode trial reached the 300-second external timeout.
- Two OpenCode HTTP requests had no confirmed usage. Its token sum is the registered minimum; unknown usage was not replaced with zero. Cached input is counted once; output includes reasoning.
- Relative to pi-gui's own R8, R9 used **23.7% more tokens** and **47.5% less time**. Lower token usage is not an automatic consequence of every improvement.
- This small corpus is not an independent evaluation, a ranking of current client releases, a billing comparison or a guarantee for other tasks/quantizations. Code has changed since R9; a new full post-fix comparison has not been run.
- Raw development artifacts remain local and are not bundled with these READMEs.

</details>

<a id="getting-started"></a>

## Get started

### Windows x64

Download the **installer** or **portable executable** from [this fork's Releases](https://github.com/DredusCLWN/pi-gui/releases). Check the release notes for the features included in that build; this README also describes development-tree changes.

1. Start your chosen local model server, or prepare a supported provider connection.
2. Open **Settings → Providers** and configure the endpoint or provider. For a local OpenAI-compatible server, use its actual base URL, such as `http://127.0.0.1:<port>/v1`.
3. Add a project folder, create a thread and choose a model and permission mode.
4. Describe the task, inspect its tool results and review the diff.

Model downloads and server setup are separate from pi-gui. Model quality, image support and resource use depend on the selected backend. The optional image helper may download its pinned assets on first use and releases its own process after idle time.

Native sandbox, built-in computer use and the bundled OCR/vision helper described here target Windows. See the [desktop guide](./apps/desktop/README.md) for platform and packaging details.

<a id="from-source"></a>

### Build from source

Requires **Node.js 22.19+** and the **pnpm version pinned in package.json**. With Corepack available, from PowerShell:

```powershell
git clone https://github.com/DredusCLWN/pi-gui.git
cd pi-gui
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @pi-gui/desktop run build
.\start-pigui.bat
```

The Windows launcher defaults to local-only mode. To also expose nonlocal providers:

```powershell
.\start-pigui.bat --full
```

Provider availability and the thread's permission mode are separate settings. Rebuild after pulling source changes before using the launcher. For hot-reload development, use `pnpm dev`.

## Permissions and data

- **Ask permission:** confirm operations through the permission flow.
- **Approve for me:** on Windows, run agent shell commands in the workspace sandbox; host escalation requires approval.
- **Full access:** explicitly allow host execution with broader permissions.

Session history uses Pi's native format. Project notes are references linked to evidence, not proof that their interpretation is correct. Removing a message from the active conversation is a logical history/context operation; it is not a promise of physical erasure from every saved file or branch.

Local-only mode controls provider availability. Cloud requests go to the configured provider, and MCP/extension services follow their own configuration. Select access deliberately and review changes before applying them.

## Shortcuts

| Action                      | Windows / Linux                                                 |
| --------------------------- | --------------------------------------------------------------- |
| Command palette             | <kbd>Ctrl</kbd> + <kbd>K</kbd>                                  |
| Open a file                 | <kbd>Ctrl</kbd> + <kbd>P</kbd>                                  |
| Toggle terminal / Review    | <kbd>Ctrl</kbd> + <kbd>J</kbd> / <kbd>Ctrl</kbd> + <kbd>R</kbd> |
| Switch recent threads       | <kbd>Ctrl</kbd> + <kbd>Tab</kbd>                                |
| Queue / steer while running | <kbd>Enter</kbd> / <kbd>Ctrl</kbd> + <kbd>Enter</kbd>           |

On macOS, applicable application shortcuts use <kbd>⌘</kbd>. Platform-specific features vary.

## For contributors

```bash
pnpm dev                    # Desktop development
pnpm lint                   # Repository lint
pnpm typecheck              # Workspace type checks
pnpm check                  # Shared baseline; does not launch Electron
pnpm --filter @pi-gui/desktop run test:e2e:core
```

Desktop changes also need the relevant real Electron checks. See [Contributing](./CONTRIBUTING.md), the [desktop guide](./apps/desktop/README.md) and [CI baseline](./docs/ci-baseline.md).

| Directory                     | Responsibility                                      |
| ----------------------------- | --------------------------------------------------- |
| `apps/desktop`                | Electron main, preload, React UI and desktop owners |
| `packages/pi-sdk-driver`      | Pi integration and agent workflow extensions        |
| `packages/session-driver`     | Portable runtime contracts                          |
| `packages/catalogs`           | Workspace/session catalogs                          |
| `packages/extension-ui`       | Desktop extension helpers                           |
| `examples/desktop-extensions` | Example extensions                                  |
| `docs`                        | Architecture, verification and design notes         |

Read the [architecture guide](./docs/architecture.md) for ownership and runtime boundaries.

## Credits and license

This fork is based on [Matthew Lam's pi-gui](https://github.com/minghinmatthewlam/pi-gui), built on the [Pi runtime](https://github.com/earendil-works/pi) and its SDK. The interface demo and screenshots above come from upstream.

[MIT](./LICENSE) · Original copyright © 2026 Matthew Lam. The existing license and attribution are preserved.
