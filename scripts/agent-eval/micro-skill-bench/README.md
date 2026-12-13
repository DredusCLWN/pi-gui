# Micro-skill benchmark

Two harnesses that measure pi-gui's deterministic learning with real sessions:

```powershell
node scripts/agent-eval/micro-skill-bench/runner.mjs --reps 3
node scripts/agent-eval/micro-skill-bench/closed-loop.mjs --reps 2
```

`runner.mjs` compares three arms on trap tasks: `off` (no notes, learning disabled), `tool` (a
seeded tool note through `ProjectNoteStore` with scoped freshness) and `user` (a hand-written note
that bypasses freshness). It loads the real
`project-notes-extension`, `lesson-facts` and `recipe-facts` from the driver, runs `pi -p`
against `strata/qwen4-35b-a3b-ud-q6_k_xl`, and grades by sandbox state. Results append to
`.artifacts/agent-eval/micro-skill-bench/results.jsonl` and resume on restart.

`closed-loop.mjs` measures the second turn in the same workspace: turn 1 may write a lesson,
turn 2 should reuse it. Sessions are stored outside the workspace so their JSONL files do not
change the workspace fingerprint that gates tool notes.

Model override: `MICRO_SKILL_MODEL`. The notes arm is an upper bound: the seeded note names the
missing fact. See `docs/agent-micro-skill-benchmark-2026-12-13.md` for results and limits.
