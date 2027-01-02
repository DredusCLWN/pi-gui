import assert from "node:assert/strict";
import test from "node:test";
import { formatCostSummary, median, summarizeCost } from "./cost-summary.mjs";

test("cost summary keeps input, cacheRead, output and wallMs separate", () => {
  const rows = [
    {
      task: "T01",
      passed: true,
      input: 3172,
      cacheRead: 10240,
      output: 771,
      wallMs: 15004,
      procedureHits: 1,
    },
    {
      task: "T02",
      passed: false,
      input: 1000,
      cacheRead: 0,
      output: 200,
      wallMs: 5000,
      procedureFallbacks: 1,
    },
  ];
  const summary = summarizeCost(rows);
  assert.equal(summary.totalInput, 4172);
  assert.equal(summary.totalCacheRead, 10240);
  assert.equal(summary.totalOutput, 971);
  assert.equal(summary.totalWallMs, 20004);
  assert.equal(summary.totalTokens, 4172 + 10240 + 971);
  assert.equal(summary.medianInput, 2086);
  assert.equal(summary.medianCacheRead, 5120);
  assert.equal(summary.medianOutput, 486);
  assert.equal(summary.medianWallMs, 10002);
  assert.equal(summary.cacheBreakdownAvailable, true);
  assert.equal(summary.procedureHits, 1);
  assert.equal(summary.procedureFallbacks, 1);
  const line = formatCostSummary(summary);
  for (const field of ["input=4172", "cacheRead=10240", "output=971", "wallMs=20004"]) {
    assert.ok(line.includes(field), line);
  }
  assert.ok(!line.includes("saved"), "must not claim token or money savings");
});

test("cost summary marks missing cache breakdown and handles empty rows", () => {
  const summary = summarizeCost([{ task: "T01", passed: true, input: 10, output: 2, wallMs: 100 }]);
  assert.equal(summary.cacheBreakdownAvailable, false);
  assert.equal(summary.totalCacheRead, 0);
  const empty = summarizeCost([]);
  assert.equal(empty.tasks, 0);
  assert.equal(empty.cacheBreakdownAvailable, false);
  assert.equal(median([]), 0);
});
