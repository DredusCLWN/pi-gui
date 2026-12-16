# Harness evolution (dev-only)

Offline loop for improving the agent harness without runtime self-editing, extra model calls in
user sessions, or model-weight changes. Everything here is a developer tool; the desktop runtime
never imports it.

## Loop

1. Run the benchmark (`scripts/agent-eval/micro-skill-bench/`) on `--split all` or
   `--split dev|heldout` with `--reps 3` and at least two models/profiles.
2. Export a compact, redacted bundle and optional proposer prompt:

   ```powershell
   node scripts/agent-eval/harness-evolution/cli.mjs bundle `
     --results .artifacts/agent-eval/micro-skill-bench/results.jsonl `
     --out .artifacts/agent-eval/harness-evolution/bundle.json `
     --prompt .artifacts/agent-eval/harness-evolution/proposer-prompt.txt
   ```

   Bundle rows are allowlisted, secrets and home paths are redacted, long details/traces are
   truncated, and the serialized UTF-8 bundle never exceeds `--max-bytes` (default 65536);
   trailing rows are omitted and counted in `omittedRows` when needed.

3. A proposer agent (outside user sessions) or a human reads the bundle/prompt and proposes a
   small harness patch. A human reviews and commits it; nothing auto-edits runtime state.
4. Re-run baseline and candidate with held-out tasks, `--reps 3`, on the same models, then gate:

   ```powershell
   node scripts/agent-eval/harness-evolution/cli.mjs gate `
     --baseline base.jsonl --candidate candidate.jsonl
   ```

   `evolutionGate` requires held-out rows, at least 3 reps per model/task, a shared model,
   `promotionDecision` (pooled criterion rate, `minDelta 0.05`, exact sign-test `alpha 0.05`,
   `minPairs 4`) and a bounded full-cost increase (`maxCacheWeightedCostRatio 0.5` by default).
   Missing `cacheWeightedTokens` fails the full-cost accounting check. Exit code 0 means
   approved; JSON always reports paired deltas and raw/cache-weighted token cost.

5. Prompt changes go through the cross-model gate (`crossModelPromptGate` /
   `cli.mjs prompt-gate --profiles <profiles.json>`): at least 2 distinct models/profiles must
   each pass the held-out gate for a general improvement; promotions on a subset are reported
   as `modelSpecific` and are not approved as general.
6. Decomposition stays off by default. `decompositionGate` (also `cli.mjs decomposition-gate`)
   returns `enabled: true` only for an explicit opt-in experiment after the held-out gate passes
   and cache-weighted overhead stays within `maxCacheWeightedOverhead` (0.5 by default); full
   cost on every row is mandatory.

## Library API

- `bundle.mjs`: `redactText`, `buildEvalBundle`, `proposerPrompt`.
- `gates.mjs`: `evidenceViolations`, `evolutionGate`, `crossModelPromptGate`, `decompositionGate`.
- Unit and CLI tests: `node --test scripts/agent-eval/harness-evolution/evolution.test.mjs`.
