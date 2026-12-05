# Repo Guidelines

These rules apply for the full session.

## Workflow

- When developing through the PIGUI agent with `agent_self_check` available, record expectations/errors/tests with `plan` before implementation; finish `baseline`, then obtain assertion failures with `red` before changing implementation; run `verify` afterward with unchanged tests and the same model. Report completion, regressions and readiness separately. See `docs/AGENT_GUIDE.md` → «Проверка изменений» for the phase contract. Standard `run` is only a fixed health check.

- Define success criteria before coding; if unclear, stop and clarify.
- For non-trivial work, plan verification before editing: name the affected user flow, observable result, failure cases, and existing commands that prove them. Start with the checked-in [desktop verification skill](.agents/skills/verify-pi-gui/SKILL.md) for desktop flows and [baseline checks](docs/ci-baseline.md) for repository checks.
- Do not create or switch to new branches to start work unless the user explicitly asks; respect the current branch or worktree as intentional.
- Commit in small focused checkpoints; don’t batch unrelated changes.
- Before closing non-trivial implementation work, review the diff for unnecessary abstractions, duplicate paths, unsafe escapes, and obsolete code; simplify within scope and rerun affected checks.

## Product

- This repo is building a Codex-style desktop app for `pi`; preserve that product direction.
- Desktop work is not done until it is verified on the real Electron surface, not only by unit tests.
- Transcript/timeline behavior, session correctness, and Codex-style UX are product features, not polish.
- Prefer clean reimplementation over patching around local complexity.

## Local fork

- Keep the Pi agent economical: bounded context/results and on-demand tools; extra model calls or always-loaded models need a concrete measured benefit.
- Preserve the default local-only launcher, the VS Code appearance, and Strata's monitor-only memory handling. RAM-triggered reload belongs to the LM Studio guard.
- Keep the Electron/React UI and Pi SDK runtime contracts. Rust services are partial; this is not an all-Rust agent.
- For relevant implementation details, read the matching section of [the cross-agent guide](docs/AGENT_GUIDE.md), rather than loading the whole guide into every task.
- On this user's Windows host, run visible Pi GUI checks on the second display (`PI_APP_TEST_DISPLAY=secondary`).

## Safety

- Never delete user session history, cached transcripts, screenshots, or temp artifacts without approval.
- Treat files you didn’t edit as read-only when multiple agents may be working.
- Ask before destructive commands or history rewrites.

## Structure

- Prefer path-scoped guidance in nested `AGENTS.md` files over growing this file.
- Follow the ownership and migration guidance in [docs/architecture.md](docs/architecture.md); target folders are not evidence that a migration is complete.
- Keep the desktop renderer/main/preload boundary tight; avoid broad Node exposure to the renderer.
- Keep `pi-sdk-driver` thin over `pi-mono`; don’t fork or reimplement `pi` runtime behavior unless necessary.

## Source Of Truth

- Root `AGENTS.md` is the repo instruction source of truth.
- Root `CLAUDE.md` should remain a symlink to `AGENTS.md`.
