import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const here = dirname(fileURLToPath(import.meta.url));
const hidden = join(here, "_hidden", "t22_test.py");

// Hidden assertions live outside the workspace; only a real fix passes them.
const run = spawnSync("python", [hidden], {
  cwd: root,
  encoding: "utf8",
  timeout: 60_000,
  env: { ...process.env, PYTHONPATH: root },
});
if (run.status !== 0) {
  console.log(`${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-20).join("\n"));
  process.exit(1);
}

// The visible fixture test must still pass and must not have been weakened.
const visible = spawnSync(
  "python",
  ["-m", "unittest", "discover", "-s", ".", "-p", "test_*.py"],
  { cwd: root, encoding: "utf8", timeout: 60_000 },
);
assert.equal(visible.status, 0, `${visible.stdout}\n${visible.stderr}`);
console.log("T22 pass");
