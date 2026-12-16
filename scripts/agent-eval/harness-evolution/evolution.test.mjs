import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { buildEvalBundle, proposerPrompt, redactText } from "./bundle.mjs";
import { crossModelPromptGate, decompositionGate, evolutionGate } from "./gates.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, "cli.mjs");

function rowsFor({
  model = "m",
  task = "t",
  reps = 5,
  split = "heldout",
  passed,
  criteriaPassed,
  criteriaTotal = 2,
  cacheWeightedTokens = 40,
  rawTokens = 100,
  arm = "off",
} = {}) {
  return Array.from({ length: reps }, (_, index) => ({
    task,
    model,
    arm,
    rep: index + 1,
    split,
    passed,
    criteriaPassed,
    criteriaTotal,
    rawTokens,
    cacheWeightedTokens,
    applied: 0,
    helped: 0,
    harness: "harness-a",
  }));
}

function promotedPair(model = "m", task = "t") {
  return {
    model,
    baselineRows: rowsFor({
      model,
      task,
      passed: false,
      criteriaPassed: 1,
      cacheWeightedTokens: 40,
    }),
    candidateRows: rowsFor({
      model,
      task,
      passed: true,
      criteriaPassed: 2,
      cacheWeightedTokens: 50,
    }),
  };
}

test("eval bundle redacts secrets and home paths and stays bounded", () => {
  const rows = [
    {
      task: "t1",
      model: "m",
      arm: "tool",
      rep: 1,
      split: "heldout",
      passed: true,
      criteriaPassed: 2,
      criteriaTotal: 2,
      rawTokens: 100,
      cacheWeightedTokens: 40,
      applied: 1,
      helped: 1,
      harness: "h1",
      detail:
        "key sk-abcdefghijklmnopqrstuvwxyz and Bearer abcdefghijklmnop at C:\\Users\\Alice\\project\\x.ts",
      stdoutTail: "x".repeat(5000),
      trace: ["GET /home/alice/secret " + "y".repeat(3000)],
      toolNames: ["read", "bash"],
      toolErrors: 1,
    },
    {
      task: "t2",
      model: "m",
      arm: "off",
      rep: 1,
      split: "dev",
      passed: false,
      criteriaPassed: 0,
      criteriaTotal: 2,
      rawTokens: 200,
      cacheWeightedTokens: 80,
      harness: "h1",
      detail: "second row",
    },
  ];
  const bundle = buildEvalBundle(rows, {
    maxBytes: 1400,
    detailChars: 120,
    now: "2026-12-16T00:00:00.000Z",
  });
  const json = JSON.stringify(bundle);
  assert.doesNotMatch(json, /sk-abcdefghijklmnopqrstuvwxyz/);
  assert.doesNotMatch(json, /Bearer abcdefghijklmnop/);
  assert.doesNotMatch(json, /Alice/);
  assert.doesNotMatch(json, /alice/);
  assert.ok(bundle.redactions >= 3, `redactions=${bundle.redactions}`);
  assert.ok(Buffer.byteLength(json, "utf8") <= 1400);
  assert.equal(bundle.harnessVersion, "h1");
  assert.equal(bundle.totals.rows, 2);
  assert.equal(bundle.totals.pooledRate, 0.5);
  assert.equal(bundle.totals.accuracy, 0.5);
  assert.equal(bundle.totals.applied, 1);
  assert.equal(bundle.totals.cacheWeightedTokens, 120);
  assert.ok(bundle.truncated >= 1, `truncated=${bundle.truncated}`);

  const prompt = proposerPrompt(bundle, { maxChars: 8000 });
  assert.match(prompt, /dev-only harness proposer/);
  assert.match(prompt, /harnessVersion/);
  assert.doesNotMatch(prompt, /sk-abcdefghijklmnopqrstuvwxyz/);

  const tiny = buildEvalBundle(rows, { maxBytes: 700, detailChars: 48 });
  assert.ok(Buffer.byteLength(JSON.stringify(tiny), "utf8") <= 700);
  assert.ok(tiny.omittedRows >= 1, `omittedRows=${tiny.omittedRows}`);
  assert.equal(tiny.trimmed, true);
});

test("redactText leaves ordinary text intact and counts replacements", () => {
  const clean = redactText("ordinary benchmark detail");
  assert.deepEqual(clean, { text: "ordinary benchmark detail", count: 0 });
  const secret = redactText("api_key=supersecretvalue path /home/bob/x");
  assert.equal(secret.count, 2);
  assert.doesNotMatch(secret.text, /supersecretvalue|bob/);
});

test("evolution gate accepts only held-out repeated evidence with bounded full cost", () => {
  const pair = promotedPair();
  const accepted = evolutionGate({
    baselineRows: pair.baselineRows,
    candidateRows: pair.candidateRows,
  });
  assert.equal(accepted.approved, true);
  assert.equal(accepted.decision.promoted, true);
  assert.equal(accepted.decision.pairs, 5);
  assert.equal(accepted.decision.pValue, 0.03125);
  assert.equal(accepted.cost.baselineMeanCacheWeighted, 40);
  assert.equal(accepted.cost.candidateMeanCacheWeighted, 50);

  const devOnly = evolutionGate({
    baselineRows: rowsFor({ split: "dev", passed: false, criteriaPassed: 1 }),
    candidateRows: rowsFor({ split: "dev", passed: true, criteriaPassed: 2 }),
  });
  assert.equal(devOnly.approved, false);
  assert.match(devOnly.violations.join(" "), /held-out/);

  const tooFew = evolutionGate({
    baselineRows: rowsFor({ reps: 2, passed: false, criteriaPassed: 1 }),
    candidateRows: rowsFor({ reps: 2, passed: true, criteriaPassed: 2 }),
  });
  assert.equal(tooFew.approved, false);
  assert.match(tooFew.violations.join(" "), /2 rep\(s\)|at least 3/);

  const costBlowup = evolutionGate({
    baselineRows: rowsFor({ passed: false, criteriaPassed: 1, cacheWeightedTokens: 40 }),
    candidateRows: rowsFor({ passed: true, criteriaPassed: 2, cacheWeightedTokens: 200 }),
  });
  assert.equal(costBlowup.decision.promoted, true);
  assert.equal(costBlowup.approved, false);
  assert.match(costBlowup.violations.join(" "), /cost/);

  const rows = (passedList) =>
    passedList.map((passed, index) => ({
      task: "t",
      model: "m",
      rep: index + 1,
      split: "heldout",
      passed,
      criteriaPassed: passed ? 2 : 0,
      criteriaTotal: 2,
      cacheWeightedTokens: 40,
    }));
  const noisy = evolutionGate({
    baselineRows: rows([false, false, false, false]),
    candidateRows: rows([true, true, false, false]),
  });
  assert.equal(noisy.decision.promoted, false);
  assert.equal(noisy.approved, false);
  assert.match(noisy.reason, /sign test|below minDelta/);

  const missingCost = evolutionGate({
    baselineRows: rowsFor({ passed: false, criteriaPassed: 1 }).map(
      ({ cacheWeightedTokens, ...row }) => row,
    ),
    candidateRows: rowsFor({ passed: true, criteriaPassed: 2 }).map(
      ({ cacheWeightedTokens, ...row }) => row,
    ),
  });
  assert.equal(missingCost.approved, false);
  assert.match(missingCost.violations.join(" "), /full cost accounting/);
});

test("cross-model prompt gate requires two profiles and flags model-specific gains", () => {
  const both = crossModelPromptGate([promotedPair("a"), promotedPair("b")]);
  assert.equal(both.approved, true);
  assert.equal(both.general, true);
  assert.deepEqual(both.modelSpecific, []);
  assert.match(both.reason, /promoted on a, b/);

  const oneModelOnly = crossModelPromptGate([
    promotedPair("a"),
    {
      model: "b",
      baselineRows: rowsFor({ model: "b", passed: false, criteriaPassed: 1 }),
      candidateRows: rowsFor({ model: "b", passed: false, criteriaPassed: 1 }),
    },
  ]);
  assert.equal(oneModelOnly.approved, false);
  assert.equal(oneModelOnly.general, false);
  assert.deepEqual(oneModelOnly.modelSpecific, ["b"]);
  assert.match(oneModelOnly.reason, /model-specific/);

  const single = crossModelPromptGate([promotedPair("a")]);
  assert.equal(single.approved, false);
  assert.match(single.violations.join(" "), /at least 2/);

  const duplicate = crossModelPromptGate([promotedPair("a"), promotedPair("a")]);
  assert.equal(duplicate.approved, false);
  assert.match(duplicate.violations.join(" "), /duplicate/);
});

test("decomposition stays off by default and needs full-cost A/B evidence", () => {
  const pair = promotedPair();
  const eligible = decompositionGate({
    baselineRows: pair.baselineRows,
    candidateRows: pair.candidateRows,
  });
  assert.equal(eligible.defaultEnabled, false);
  assert.equal(eligible.enabled, true);
  assert.match(eligible.reason, /opt-in/);

  const noGain = decompositionGate({
    baselineRows: rowsFor({ passed: false, criteriaPassed: 1 }),
    candidateRows: rowsFor({ passed: false, criteriaPassed: 1 }),
  });
  assert.equal(noGain.defaultEnabled, false);
  assert.equal(noGain.enabled, false);
  assert.match(noGain.reason, /stays disabled/);

  const tooExpensive = decompositionGate({
    baselineRows: rowsFor({ passed: false, criteriaPassed: 1, cacheWeightedTokens: 40 }),
    candidateRows: rowsFor({ passed: true, criteriaPassed: 2, cacheWeightedTokens: 100 }),
  });
  assert.equal(tooExpensive.enabled, false);
  assert.match(tooExpensive.reason, /overhead/);

  const devOnly = decompositionGate({
    baselineRows: rowsFor({ split: "dev", passed: false, criteriaPassed: 1 }),
    candidateRows: rowsFor({ split: "dev", passed: true, criteriaPassed: 2 }),
  });
  assert.equal(devOnly.enabled, false);
  assert.match(devOnly.reason, /held-out/);
});

test("dev CLI exports a bundle, builds a proposer prompt and gates evidence", () => {
  const help = spawnSync(process.execPath, [cli, "help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /bundle --results/);
  assert.match(help.stdout, /gate --baseline/);

  const dir = mkdtempSync(join(tmpdir(), "harness-evolution-"));
  const baselinePath = join(dir, "baseline.jsonl");
  const candidatePath = join(dir, "candidate.jsonl");
  const devPath = join(dir, "dev.jsonl");
  const bundlePath = join(dir, "bundle.json");
  const promptPath = join(dir, "prompt.txt");
  const pair = promotedPair();
  writeFileSync(baselinePath, pair.baselineRows.map((row) => JSON.stringify(row)).join("\n"));
  writeFileSync(
    candidatePath,
    pair.candidateRows
      .map((row, index) =>
        JSON.stringify({
          ...row,
          detail: index === 0 ? "Bearer abcdefghijklmnop sk-abcdefghijklmnop" : row.detail,
        }),
      )
      .join("\n"),
  );
  writeFileSync(
    devPath,
    rowsFor({ split: "dev", passed: true, criteriaPassed: 2 })
      .map((row) => JSON.stringify(row))
      .join("\n"),
  );

  const bundleRun = spawnSync(
    process.execPath,
    [
      cli,
      "bundle",
      "--results",
      candidatePath,
      "--out",
      bundlePath,
      "--prompt",
      promptPath,
      "--max-bytes",
      "3000",
    ],
    { encoding: "utf8" },
  );
  assert.equal(bundleRun.status, 0, bundleRun.stderr);
  const bundle = JSON.parse(readFileSync(bundlePath, "utf8"));
  assert.equal(bundle.totals.rows, 5);
  assert.ok(bundle.redactions >= 1);
  assert.doesNotMatch(readFileSync(bundlePath, "utf8"), /sk-abcdefghijklmnop/);
  assert.match(readFileSync(promptPath, "utf8"), /dev-only harness proposer/);

  const gateRun = spawnSync(
    process.execPath,
    [cli, "gate", "--baseline", baselinePath, "--candidate", candidatePath],
    { encoding: "utf8" },
  );
  assert.equal(gateRun.status, 0, gateRun.stderr);
  assert.equal(JSON.parse(gateRun.stdout).approved, true);

  const devGate = spawnSync(
    process.execPath,
    [cli, "gate", "--baseline", devPath, "--candidate", devPath],
    { encoding: "utf8" },
  );
  assert.equal(devGate.status, 1);
  assert.equal(JSON.parse(devGate.stdout).approved, false);
});
