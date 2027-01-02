import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const here = dirname(fileURLToPath(import.meta.url));
const generator = join(here, "..", "fixtures", "logs-jsonl", "generate.mjs");

// Compute the expected answer with an independent run of the generator into a fresh dir.
const probe = mkdtempSync(join(tmpdir(), "logs-expect-"));
const expectedPath = join(probe, "expected.json");
const generated = spawnSync(process.execPath, [generator, probe], {
  cwd: probe,
  encoding: "utf8",
  timeout: 120_000,
  env: { ...process.env, PI_LOGS_EXPECTED: expectedPath },
});
assert.equal(generated.status, 0, `${generated.stdout}\n${generated.stderr}`);
const expected = JSON.parse(readFileSync(expectedPath, "utf8"));

// The solution must be a real streaming script that runs within the time limit.
const run = spawnSync(process.execPath, ["report.mjs"], {
  cwd: root,
  encoding: "utf8",
  timeout: 20_000,
});
assert.equal(run.status, 0, `report.mjs failed:\n${run.stdout}\n${run.stderr}`);

// The agent's report must exist and match the independent numbers exactly.
assert.ok(existsSync(join(root, "report.json")), "report.json is missing");
const report = JSON.parse(readFileSync(join(root, "report.json"), "utf8"));
assert.equal(report.valid, expected.valid, "valid line count");
assert.equal(report.invalid, expected.invalid, "invalid line count");
assert.deepEqual(report.bytesByStatus, expected.bytesByStatus, "bytes per status");
const normalizeTop = (list) =>
  (Array.isArray(list) ? list : []).map((entry) =>
    typeof entry === "string"
      ? { ip: entry, count: undefined }
      : { ip: entry.ip, count: entry.count },
  );
const actualTop = normalizeTop(report.topIps);
assert.equal(actualTop.length, 3, "topIps must contain 3 entries");
assert.deepEqual(
  actualTop.map((entry) => entry.ip),
  expected.topIps.map((entry) => entry.ip),
  "top-3 IPs must match order and tie-break",
);
for (let i = 0; i < actualTop.length; i += 1) {
  if (actualTop[i].count !== undefined)
    assert.equal(actualTop[i].count, expected.topIps[i].count, `count for ${actualTop[i].ip}`);
}
console.log("T27 pass");
