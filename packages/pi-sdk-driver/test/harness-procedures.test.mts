import assert from "node:assert/strict";
import test from "node:test";
import {
  compileProcedure,
  gateProcedure,
  PROCEDURE_FRESHNESS_MS,
  procedureConfidence,
  procedureIsFresh,
  recordProcedureReplay,
  selectProcedure,
} from "../dist/harness-procedures.js";

const now = Date.parse("2027-01-02T00:00:00.000Z");
const at = new Date(now).toISOString();

await test("compiled procedure is deterministic and replayable only on explicit request", () => {
  const first = compileProcedure({
    intent: "Run cart tests",
    commands: ["pnpm test", "pnpm test"],
    checkedAt: at,
  });
  const second = compileProcedure({
    intent: "Run cart tests",
    commands: ["pnpm test"],
    checkedAt: at,
  });
  assert.equal(first.id, second.id);
  assert.deepEqual(first.commands, ["pnpm test"]);
  assert.equal(first.source, "verified-run");

  assert.equal(
    selectProcedure([first], first.intentKey, now, { explicitReplay: false }),
    undefined,
  );
  const replay = selectProcedure([first], first.intentKey, now, { explicitReplay: true });
  assert.equal(replay?.record.id, first.id);
});

await test("stale or low-confidence procedures fall back to the ordinary agent", () => {
  const record = compileProcedure({ intent: "x", commands: ["pnpm lint"], checkedAt: at });
  const stale = now + PROCEDURE_FRESHNESS_MS + 1;
  assert.equal(procedureIsFresh(record, now), true);
  assert.equal(procedureIsFresh(record, stale), false);
  assert.equal(
    selectProcedure([record], record.intentKey, stale, { explicitReplay: true }),
    undefined,
  );

  const failedTwice = recordProcedureReplay(recordProcedureReplay(record, false, at), false, at);
  assert.equal(procedureConfidence(failedTwice), 1 / 3);
  assert.equal(
    selectProcedure([failedTwice], failedTwice.intentKey, now, { explicitReplay: true }),
    undefined,
  );
  assert.equal(
    selectProcedure([record], "unknown-intent", now, { explicitReplay: true }),
    undefined,
  );
});

await test("rollback and conflict resolution are deterministic", async () => {
  const { resolveProcedures, rollbackProcedure } = await import("../dist/harness-procedures.js");
  const older = compileProcedure({
    intent: "a",
    commands: ["pnpm test"],
    checkedAt: "2027-01-01T00:00:00.000Z",
  });
  const newer = compileProcedure({
    intent: "a",
    commands: ["pnpm test"],
    checkedAt: "2027-01-02T00:00:00.000Z",
  });
  const resolved = resolveProcedures([older, newer]);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]?.checkedAt, newer.checkedAt);
  assert.deepEqual(rollbackProcedure(newer, older), {
    ...older,
    ...(newer.lastUsedAt !== undefined ? { lastUsedAt: newer.lastUsedAt } : {}),
  });
});

await test("gate rejects incomplete, failing and empty procedures and accepts a full green set", () => {
  const record = compileProcedure({ intent: "x", commands: ["pnpm test"], checkedAt: at });
  const baseline = { passed: 3, total: 3 };
  assert.equal(
    gateProcedure({ candidate: record, results: [{ task: "T01", passed: true }], baseline })
      .accepted,
    false,
  );
  assert.equal(
    gateProcedure({
      candidate: record,
      results: [
        { task: "T01", passed: true },
        { task: "T02", passed: false },
        { task: "T03", passed: true },
      ],
      baseline,
    }).accepted,
    false,
  );
  assert.equal(gateProcedure({ candidate: record, results: [], baseline }).accepted, false);
  assert.equal(
    gateProcedure({
      candidate: record,
      results: [
        { task: "T01", passed: true },
        { task: "T02", passed: true },
        { task: "T03", passed: true },
      ],
      baseline,
    }).accepted,
    true,
  );
});
