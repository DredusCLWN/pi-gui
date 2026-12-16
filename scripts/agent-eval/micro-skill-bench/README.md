# Micro-skill benchmark

Harnesses that measure pi-gui's deterministic learning with real sessions:

```powershell
# Trap tasks: off / tool (seeded note) / user (bypasses freshness)
node scripts/agent-eval/micro-skill-bench/runner.mjs --reps 3
node scripts/agent-eval/micro-skill-bench/runner.mjs --split heldout --models provider/a,provider/b

# Closed loop: does a lesson written by turn 1 change turn 2?
node scripts/agent-eval/micro-skill-bench/closed-loop.mjs --reps 3 --models provider/a

# Cache-aware accumulation A/B (control vs learn over a fixed 4-step sequence)
node scripts/agent-eval/micro-skill-bench/ab-cost.mjs --reps 3
node scripts/agent-eval/micro-skill-bench/ab-cost.mjs --models provider/a,provider/b --plan

# Pure metrics and task-split checks (no model needed)
node --test scripts/agent-eval/micro-skill-bench/metrics.test.mjs
```

`runner.mjs` compares arms on trap tasks: `off` (no notes, learning disabled), `tool` (a seeded
tool note through `ProjectNoteStore` with scoped freshness) and `user` (a hand-written note that
bypasses freshness). Tasks have `split: "dev"` (8 traps) or `split: "heldout"` (4 independent
tasks); `--split all|dev|heldout`, `--tasks id1,id2`, `--models a,b` (or `--model`), `--reps N`
(default 3). It loads the real `project-notes-extension`, `lesson-facts` and `recipe-facts` from
the driver, runs `pi -p` against the configured model, and grades by sandbox state. Results append
to `.artifacts/agent-eval/micro-skill-bench/results.jsonl` and resume on restart. Each row records
raw and cache-weighted tokens (`input`, `cacheRead`, `cacheWrite`, `output`), `applied`/`helped`
note counters, seeded-note `seedApplied`/`seedHelped`, note count and bytes.

`closed-loop.mjs` measures the second turn in the same workspace: turn 1 may write a lesson,
turn 2 should reuse it. Sessions are stored outside the workspace so their JSONL files do not
change the workspace fingerprint that gates tool notes. It also reports raw/weighted tokens,
`applied`/`helped` and note bytes.

`ab-cost.mjs` compares `control` (learning disabled) and `learn` (real learner) over a fixed
four-step sequence per rep: seed failure/lesson (cold cache accumulation cost), reuse note,
unrelated question (noise cost), second lesson. It reports first-step cost, later-step cost,
total per-rep cost, accuracy, `applied`/`helped`, final note count and bytes, and the
`learn - control` deltas. Raw tokens are always printed; `--cache-read-weight` and
`--cache-write-weight` set the transparent cost model (defaults 0.1 and 1.25; input/output 1).
These weights are a configurable accounting model, not a provider bill. `--plan` prints the cell
grid without starting a model.

Model override: `MICRO_SKILL_MODEL` or `--models`/`--model`. The notes arm is an upper bound: the
seeded note names the missing fact. See `docs/agent-micro-skill-benchmark-2026-12-13.md` and
`docs/agent-adaptation-micro-skills.md` for results and limits.
