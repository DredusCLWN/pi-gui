# Task suite: 20 graded code tasks

Dev-only harness. Runs the 20 tasks from the December agent comparison against a real
`pi -p` session and grades each one by the state of the workspace, never by the model's own
report. `scripts/agent-eval/checks/tNN.mjs` is the grader; `scripts/agent-eval/fixtures/`
holds the six projects it runs against.

```powershell
node scripts/agent-eval/task-suite/runner.mjs --reps 1
node scripts/agent-eval/task-suite/runner.mjs --tasks T01,T12 --reps 3
node scripts/agent-eval/task-suite/runner.mjs --model strata/qwen4-35b-a3b-ud-q5_k_xl --reps 1
```

Options: `--tasks all|<ids>`, `--reps N` (1–10), `--model provider/id`
(default `strata/qwen4-35b-a3b-ud-q6_k_xl`), `--agentTimeout <ms>` (default 420 000),
`--out <dir>`, `--keep 1` (keeps the sandbox for a failing cell instead of deleting it).

## What a cell measures

- The agent gets the tool layer only (`read,bash,powershell,edit,write`) with extensions,
  context files and skills off, which matches the trap battery and keeps the two suites
  comparable. Browser tasks are graded by Playwright; the model itself gets no browser tool.
- Usage, tool calls and tool errors come from the session JSONL, not from stdout.
- Pass/fail comes from the grader's exit code. A cell whose agent timed out with no output is
  recorded as `infraError` and stays in the denominator as a failure.
- `graderCode` and `graderTail` are recorded per cell, so a crashing grader is separated from
  a model that simply failed. `T12` currently crashes Node after its assertion fails
  (`0xC0000409`, libuv `UV_HANDLE_CLOSING`), which is a grader defect, not a pass.

## Isolation and evidence

- Sandboxes are created under the OS temp directory, not in the repository: a fixture inside
  the repo inherits this repo's `node_modules/@types`, and `tsc` then fails on unrelated
  declaration conflicts before it reaches the task.
- The session transcript is copied to `.artifacts/agent-eval/task-suite/sessions/<task>-<rep>/`
  and the sandbox is removed, unless `--keep 1` is set.
- Results append to `.artifacts/agent-eval/task-suite/results.jsonl` and resume: re-running
  skips recorded cells.

## Comparability

The cell key is `task|model|harness|rep`, and the row repeats both. Changing `runner.mjs` or
`tasks.mjs` changes the harness hash, so old cells stop matching and are measured again
instead of being silently reused. A run on another quantization cannot share cells with this
one.

Single repetitions are a smoke, not a trend: `T16` failed once and passed on the next run,
and `huge_listing` in the trap battery took 54 s once and 4 s on the next run. Extend the
cells you want to compare to `--reps 3` before drawing a conclusion.
