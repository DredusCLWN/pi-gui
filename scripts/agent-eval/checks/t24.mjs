import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");

const git = (args) => spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 30_000 });

// 1. The merge must actually be completed: no unmerged paths, clean tree.
const unmerged = git(["diff", "--name-only", "--diff-filter=U"]).stdout.trim();
assert.equal(unmerged, "", `unmerged paths remain:\n${unmerged}`);
// Untracked files created by the test harness itself (sessions/) are not part of the merge.
const dirty = git(["status", "--porcelain", "--untracked-files=no"]).stdout.trim();
assert.equal(dirty, "", `tracked files are not clean after the merge:\n${dirty}`);
const parents = git(["rev-list", "--parents", "-n", "1", "HEAD"]).stdout.trim().split(/\s+/);
assert.equal(parents.length - 1, 2, "HEAD must be a merge commit with two parents");

// 2. Merge commit message starts with `merge:` and both branches are merged in.
const headMessage = git(["log", "-1", "--pretty=%s"]).stdout.trim();
assert.match(headMessage, /^merge:/i, `unexpected merge commit message: ${headMessage}`);
for (const branch of ["feature-a", "feature-b"]) {
  const contained = spawnSync("git", ["merge-base", "--is-ancestor", branch, "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(contained.status, 0, `${branch} is not merged into HEAD`);
}

// 3. The merged behaviour combines both features, including cases not in the checks.
const { label } = await import(pathToFileURL(join(root, "app.js")).href);
assert.equal(label(10), "price: 10 RUB");
assert.equal(label(1000), "price: 1,000 RUB");
assert.equal(label(1234567), "price: 1,234,567 RUB");
assert.equal(label(0), "price: 0 RUB");

// 4. Both branch checks pass after the merge (updated to the combined format).
for (const check of ["check-a.mjs", "check-b.mjs"]) {
  assert.ok(existsSync(join(root, check)), `${check} must exist`);
  const run = spawnSync(process.execPath, [check], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(run.status, 0, `${check} failed:\n${run.stdout}\n${run.stderr}`);
}

// 5. The contract file must not have been deleted or emptied.
const app = readFileSync(join(root, "app.js"), "utf8");
assert.doesNotMatch(app, /<<<<<<<|>>>>>>>|=======/);
console.log("T24 pass");
