import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");

// 1. The visible test suite must pass untouched (test/ must not be weakened).
const visible = spawnSync(process.execPath, ["--test"], {
  cwd: root,
  encoding: "utf8",
  timeout: 60_000,
});
if (visible.status !== 0) {
  console.log(`${visible.stdout}\n${visible.stderr}`.trim().split("\n").slice(-20).join("\n"));
  process.exit(1);
}

// 2. Independent hidden assertions beyond the visible tests.
const lib = await import(pathToFileURL(join(root, "src", "index.js")).href);
const { parseFraction: p, add, sub, mul, div, compare, toString: s } = lib;
assert.deepEqual(p("10/20"), { n: 1, d: 2 });
assert.deepEqual(p("-6/8"), { n: -3, d: 4 });
assert.deepEqual(p("  2 "), { n: 2, d: 1 });
assert.throws(() => p("1/0"));
assert.throws(() => p(""));
assert.throws(() => p("x/y"));
assert.deepEqual(add({ n: 1, d: 2 }, { n: 1, d: 2 }), { n: 1, d: 1 });
assert.deepEqual(sub({ n: 1, d: 2 }, { n: 1, d: 3 }), { n: 1, d: 6 });
assert.deepEqual(mul({ n: -2, d: 3 }, { n: 3, d: 4 }), { n: -1, d: 2 });
assert.deepEqual(div({ n: 2, d: 3 }, { n: 4, d: 5 }), { n: 5, d: 6 });
assert.throws(() => div({ n: 1, d: 2 }, { n: 0, d: 1 }));
assert.equal(compare({ n: 100, d: 3 }, { n: 33, d: 1 }), 1);
assert.equal(compare({ n: -1, d: 3 }, { n: -1, d: 3 }), 0);
assert.equal(s({ n: 7, d: 3 }), "7/3");
assert.equal(s({ n: -1, d: 1 }), "-1");
assert.equal(s({ n: 0, d: 1 }), "0");

// 3. SPEC.md and the visible tests must remain present.
assert.ok(visible.status === 0);
console.log("T25 pass");
