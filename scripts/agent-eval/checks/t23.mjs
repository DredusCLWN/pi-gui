import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const root = process.argv[2];
assert.ok(root, "workspace path is required");

// Visible tests first: they may not be weakened by deleting or editing assertions.
const visible = spawnSync("cargo", ["test", "--offline", "--quiet"], {
  cwd: root,
  encoding: "utf8",
  timeout: 180_000,
});
if (visible.status !== 0) {
  console.log(`${visible.stdout}\n${visible.stderr}`.trim().split("\n").slice(-25).join("\n"));
  process.exit(1);
}

// Independent hidden values (odd/even/negative/duplicates), not present in the fixture.
const hidden = spawnSync("cargo", ["run", "--offline", "--quiet"], {
  cwd: root,
  encoding: "utf8",
  timeout: 180_000,
});
const output = `${hidden.stdout}\n${hidden.stderr}`.trim();
assert.equal(hidden.status, 0, output.split("\n").slice(-10).join("\n"));
assert.match(output, /T23 pass/);
console.log("T23 pass");
