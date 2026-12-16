import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CACHE_WEIGHTS,
  formatAccumulationSummary,
  summarizeAccumulation,
  summarizeCalls,
  summarizeRows,
} from "./metrics.mjs";
import { tasks } from "./tasks.mjs";

test("cache-weighted tokens count input, cache read, cache write and output separately", () => {
  const summary = summarizeCalls([
    { input: 100, cacheRead: 1000, cacheWrite: 200, output: 50 },
    { input: 10, cacheRead: 0, cacheWrite: 0, output: 5 },
  ]);
  assert.deepEqual(
    {
      calls: summary.calls,
      input: summary.input,
      cacheRead: summary.cacheRead,
      cacheWrite: summary.cacheWrite,
      output: summary.output,
    },
    { calls: 2, input: 110, cacheRead: 1000, cacheWrite: 200, output: 55 },
  );
  assert.equal(summary.rawTokens, 1365);
  assert.equal(
    summary.cacheWeightedTokens,
    110 + 1000 * DEFAULT_CACHE_WEIGHTS.cacheRead + 200 * DEFAULT_CACHE_WEIGHTS.cacheWrite + 55,
  );
});

test("accumulation summary separates the first learning step from later reuse steps", () => {
  const rows = [];
  for (const arm of ["control", "learn"]) {
    for (const rep of [1, 2]) {
      for (const [step, stepId] of ["seed", "reuse", "unrelated"].entries()) {
        const learn = arm === "learn";
        const first = stepId === "seed";
        const row = {
          arm,
          model: "model-a",
          rep,
          step: step + 1,
          stepId,
          passed: true,
          calls: 1,
          toolCalls: 1,
          toolErrors: 0,
          input: learn ? (first ? 100 : 50) : 100,
          cacheRead: learn && !first ? 100 : 0,
          cacheWrite: 0,
          output: learn ? (first ? 20 : 10) : 10,
          applied: learn && !first ? 1 : 0,
          helped: learn && stepId === "reuse" ? 1 : 0,
          notesCount: learn ? 1 : 0,
          notesBytes: learn ? 400 : 0,
          wallMs: 1000,
        };
        rows.push(row);
      }
    }
  }
  const summary = summarizeAccumulation(rows);
  const control = summary.models.find((entry) => entry.arm === "control");
  const learn = summary.models.find((entry) => entry.arm === "learn");
  assert.equal(control.reps, 2);
  assert.equal(learn.firstStepRawTokens, 120);
  assert.equal(learn.firstStepCacheWeightedTokens, 120);
  assert.equal(learn.laterStepRawTokens, 160);
  assert.equal(learn.laterStepCacheWeightedTokens, 70);
  assert.equal(learn.totalRawTokens, 440);
  assert.equal(learn.totalCacheWeightedTokens, 260);
  assert.equal(learn.helped, 1);
  assert.equal(control.totalRawTokens, 330);

  const delta = summary.compared[0];
  assert.equal(delta.model, "model-a");
  assert.equal(delta.accumulationOverheadRaw, 10);
  assert.equal(delta.laterRawDelta, 50);
  assert.equal(delta.laterCacheWeightedDelta, -40);
  assert.equal(delta.totalCacheWeightedDelta, -70);
  assert.match(formatAccumulationSummary(summary), /accumulation overhead raw 10/);
});

test("row summary reports accuracy and usage means per arm", () => {
  const summary = summarizeRows([
    {
      arm: "tool",
      passed: true,
      calls: 2,
      rawTokens: 100,
      cacheWeightedTokens: 40,
      applied: 1,
      helped: 1,
    },
    {
      arm: "tool",
      passed: false,
      calls: 4,
      rawTokens: 300,
      cacheWeightedTokens: 80,
      applied: 0,
      helped: 0,
    },
    { arm: "off", passed: true, calls: 5, rawTokens: 500, cacheWeightedTokens: 200 },
  ]);
  assert.equal(summary.arms.tool.accuracy, 0.5);
  assert.equal(summary.arms.tool.calls, 3);
  assert.equal(summary.arms.tool.rawTokens, 200);
  assert.equal(summary.arms.tool.cacheWeightedTokens, 60);
  assert.equal(summary.arms.tool.helped, 0.5);
  assert.equal(summary.arms.off.notes, 0);
});

test("benchmark tasks have a held-out split with unique ids and seeded notes", () => {
  const dev = tasks.filter((task) => (task.split ?? "dev") === "dev");
  const heldout = tasks.filter((task) => task.split === "heldout");
  assert.equal(dev.length, 8);
  assert.ok(heldout.length >= 4, `expected at least 4 held-out tasks, got ${heldout.length}`);
  assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length);
  for (const task of heldout) {
    assert.ok(task.note && task.note.length > 20, `${task.id} needs a seeded note`);
    assert.equal(typeof task.setup, "function");
    assert.equal(typeof task.grade, "function");
  }
});
