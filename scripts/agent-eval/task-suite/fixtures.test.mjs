import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { LEVELS, TASKS, TASK_SUITE_VERSION } from "./tasks.mjs";
import { summarizeReps as summarizeRows } from "../flake.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, "..", "fixtures");

test("T01 keeps the discount bug isolated from the clean cart tasks", async () => {
  const t01 = TASKS.find((task) => task.id === "T01");
  assert.equal(t01?.fixture, "cart-js-discount-bug");
  for (const id of ["T05", "T14", "T20"]) {
    const task = TASKS.find((row) => row.id === id);
    assert.equal(task?.fixture, "cart-js", id);
  }
  const buggy = await import(
    pathToFileURL(join(fixtures, "cart-js-discount-bug", "src", "cart.js")).href
  );
  const clean = await import(pathToFileURL(join(fixtures, "cart-js", "src", "cart.js")).href);
  assert.equal(buggy.applyDiscount(100, 0.1), 80);
  assert.equal(clean.applyDiscount(100, 0.1), 90);
  assert.equal(TASK_SUITE_VERSION, 9);
});

test("suite version 9 exposes Core tasks and run options", () => {
  assert.deepEqual(LEVELS, ["core", "desktop"]);
  const removed = ["T03", "T04", "T06", "T09", "T10", "T11", "T13", "T19"];
  for (const id of removed)
    assert.equal(
      TASKS.some((task) => task.id === id),
      false,
      id,
    );
  assert.equal(TASKS.length, 23, "13 kept T01-T21 tasks plus 10 Core tasks");
  const ids = TASKS.filter((task) => task.id >= "T22").map((task) => task.id);
  assert.equal(ids.length, 10, "ten new Core tasks T22-T31");
  assert.deepEqual(ids, ["T22", "T23", "T24", "T25", "T26", "T27", "T28", "T29", "T30", "T31"]);
  for (const id of ids) {
    const task = TASKS.find((row) => row.id === id);
    assert.equal(task?.level, "core", id);
    assert.ok(task?.fixture, `${id} fixture`);
    assert.ok(task?.prompt?.length > 40, `${id} prompt`);
  }
  const runner = readFileSync(join(here, "runner.mjs"), "utf8");
  assert.match(runner, /arm: "plain"/);
  assert.match(runner, /level: "all"/);
  assert.match(runner, /maxTokens: String\(DEFAULT_MAX_TOKENS\)/);
  assert.match(runner, /armArguments\(config\.arm, sandbox\)/);
  assert.match(runner, /token budget exceeded/);
});

test("canonical detailed prompts cover T05/T12/T15 contracts", () => {
  const prompts = Object.fromEntries(TASKS.map((task) => [task.id, task.prompt]));
  assert.match(prompts.T05, /два параллельных вызова при остатке 1/);
  assert.match(prompts.T12, /возвращай 404/);
  assert.match(prompts.T15, /loadSettings\(path\).*path \+ "\.bak"/);
});

test("T08 fixture declares its TypeScript toolchain and prompt installs it", () => {
  const t08 = TASKS.find((task) => task.id === "T08");
  assert.equal(t08?.fixture, "ledger-types");
  assert.match(t08?.prompt ?? "", /pnpm install/);
  const pkg = JSON.parse(readFileSync(join(fixtures, "ledger-types", "package.json"), "utf8"));
  assert.equal(pkg.devDependencies?.typescript, "5.9.3");
});

test("the clean cart baseline has no unrelated failing cart test", () => {
  const root = join(fixtures, "cart-js");
  const result = spawnSync(process.execPath, ["--test", "test/cart.test.js"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const source = readFileSync(join(root, "src", "cart.js"), "utf8");
  assert.doesNotMatch(source, /\*\s*2\s*;/);
  assert.match(source, /price\s*-\s*price\s*\*\s*rate\s*;/);
});

test("suite report keeps input, cacheRead, output and wallMs separate", () => {
  const source = readFileSync(join(here, "runner.mjs"), "utf8");
  assert.match(
    source,
    /input=\$\{row\.input\} cacheRead=\$\{row\.cacheRead\} output=\$\{row\.output\} wallMs=\$\{row\.wallMs\}/,
  );
  assert.match(source, /medianCacheRead: median\(rows\.map\(\(row\) => row\.cacheRead\)\)/);
  assert.match(
    source,
    /perTask: rows\.map\(\(row\) => \(\{[\s\S]*?input: row\.input,[\s\S]*?cacheRead: row\.cacheRead,[\s\S]*?output: row\.output,/,
  );
  const rows = [
    {
      task: "T01",
      status: "pass",
      passed: true,
      tokens: 10,
      input: 2,
      cacheRead: 5,
      output: 3,
      wallMs: 100,
    },
  ];
  const summary = summarizeRows(rows);
  assert.equal(summary.tasks[0].outcome, "stable");
});
