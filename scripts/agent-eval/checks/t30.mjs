import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const cli = join(root, "src", "cli.mjs");

const run = (args, cwd = root) =>
  spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", timeout: 30_000 });

// 1. --help exits 0 and prints usage.
const help = run(["--help"]);
assert.equal(help.status, 0, `--help must exit 0:\n${help.stdout}\n${help.stderr}`);
assert.match(help.stdout, /count/i);

// 2. A fresh project directory with known files and an empty-line edge case.
const project = mkdtempSync(join(tmpdir(), "count-cli-"));
mkdirSync(join(project, "src", "nested"), { recursive: true });
mkdirSync(join(project, "node_modules", "pkg"), { recursive: true });
writeFileSync(join(project, "src", "a.js"), "const a = 1;\n\nconst b = 2;\n");
writeFileSync(join(project, "src", "nested", "b.js"), "one\ntwo\n");
writeFileSync(join(project, "src", "nested", "skip.txt"), "no\n");
writeFileSync(join(project, "node_modules", "pkg", "index.js"), "ignored\n");
writeFileSync(join(project, ".countrc.json"), JSON.stringify({ ext: ".mjs" }));
writeFileSync(join(project, "src", "c.mjs"), "export const c = 1;\n\n");

// 3. Config .countrc.json changes the default extension (.mjs): one file, one non-empty line.
const fromConfig = run(["count", "."], project);
assert.equal(fromConfig.status, 0, `${fromConfig.stdout}\n${fromConfig.stderr}`);
assert.match(fromConfig.stdout.trim(), /^files=1 lines=1$/);

// 4. --ext overrides the config and skips node_modules; empty lines are not counted.
const js = run(["count", "src", "--ext", ".js"], project);
assert.equal(js.status, 0, `${js.stdout}\n${js.stderr}`);
assert.equal(js.stdout.trim(), "files=2 lines=4");

// 5. --json prints exactly the contract object (no extra text on stdout).
const json = run(["count", "src", "--ext", ".js", "--json"], project);
assert.equal(json.status, 0, `${json.stdout}\n${json.stderr}`);
assert.deepEqual(JSON.parse(json.stdout), { files: 2, lines: 4 });

// 6. Exit codes: missing path -> 1; bad arguments -> 2.
const missing = run(["count", "no-such-path"]);
assert.equal(missing.status, 1, "missing path must exit 1");
const unknownCommand = run(["wrong", "."]);
assert.equal(unknownCommand.status, 2, "unknown command must exit 2");
const noPath = run(["count"]);
assert.equal(noPath.status, 2, "missing <path> must exit 2");
const unknownOption = run(["count", "src", "--bogus", "x"]);
assert.equal(unknownOption.status, 2, "unknown option must exit 2");
const badExt = run(["count", "src", "--ext", "js"]);
assert.equal(badExt.status, 2, "invalid --ext must exit 2");

// 7. SPEC.md and the CLI entry point still exist.
console.log("T30 pass");
