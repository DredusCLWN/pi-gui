import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const readme = await readFile(join(root, "README.md"), "utf8");

assert.match(readme, /\brate\b/i, "README must document the rate parameter");
assert.match(readme, /0\s*(?:\.\.|–|-)\s*1/, "README must document the 0..1 range");
assert.match(readme, /applyDiscount\(100,\s*0\.1\)/, "README must show a rate-based example");
console.log("T04 pass");
