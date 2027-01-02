import assert from "node:assert/strict";
import test from "node:test";
import { buildResearchHandoff, RESEARCH_HANDOFF_CHARS } from "../dist/research-delegate.js";
import { declaredProjectChecks, selectVerificationPlan } from "../dist/project-verification.js";

await test("deterministic check selection stays wide when the mapping is ambiguous", () => {
  const all = ["build", "test", "typecheck", "lint"] as const;
  const wide = selectVerificationPlan(["src/index.ts"], all);
  assert.equal(wide.narrow, false);
  assert.equal(wide.check, "test");
  assert.match(wide.reason, /widest declared check/);

  const testsOnly = selectVerificationPlan(["test/a.test.ts"], all);
  assert.equal(testsOnly.check, "test");
  assert.equal(testsOnly.narrow, true);

  const noChanges = selectVerificationPlan([], all);
  assert.equal(noChanges.narrow, false);
  assert.equal(noChanges.check, "build");

  const empty = selectVerificationPlan(["src/index.ts"], []);
  assert.equal(empty.check, "test");
  assert.equal(empty.narrow, false);
});

await test("declaredProjectChecks lists only declared manifest scripts", async () => {
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = await mkdtemp(join(tmpdir(), "pi-check-plan-"));
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ scripts: { test: "node --test", lint: "eslint ." } }),
  );
  const declared = await declaredProjectChecks(root);
  assert.deepEqual(declared, ["test", "lint"]);
  const plan = selectVerificationPlan(["src/foo.ts"], declared);
  assert.equal(plan.check, "test");
  assert.equal(plan.narrow, false);
});

await test("role/phase context packs are bounded and route tools by phase", async () => {
  const { buildContextPack, routeSubagent } = await import("../dist/subagent-settings.js");
  const pack = buildContextPack({
    phase: "research",
    goal: "Find where compaction summary is protected",
    constraints: ["do not restart the app"],
    changedFiles: ["packages/pi-sdk-driver/src/local-compaction-state.ts"],
    verificationCommand: "pnpm test",
    budgetTokens: 300,
  });
  assert.ok(pack.length <= 2500);
  assert.match(pack, /## Phase: research/);
  assert.match(pack, /read-only: no edits, no shell, no nested delegation/);
  assert.match(pack, /local-compaction-state\.ts/);
  assert.match(pack, /about 300 tokens/);
  const tools = ["read", "grep", "edit", "delegate_research", "project_verify"];
  assert.deepEqual(routeSubagent("research", tools).allowedTools, ["read", "grep"]);
  assert.deepEqual(routeSubagent("verification", tools).allowedTools, [
    "read",
    "grep",
    "project_verify",
  ]);
  assert.deepEqual(routeSubagent("child-thread", tools).allowedTools, [
    "read",
    "grep",
    "edit",
    "project_verify",
  ]);
});

await test("routeSubagentTarget applies subagent settings to the phase route", async () => {
  const { routeSubagentTarget } = await import("../dist/subagent-settings.js");
  const tools = ["read", "grep", "edit", "project_verify"];
  const defaults = {
    modelMode: "inherit",
    provider: "",
    modelId: "",
    effort: "inherit",
  };
  const research = routeSubagentTarget(
    { ...defaults } as never,
    { model: { provider: "p", modelId: "m" }, thinkingLevel: "high" },
    "research",
    tools,
  );
  assert.equal(research.model?.modelId, "m");
  assert.equal(research.thinkingLevel, "high");
  assert.deepEqual(research.allowedTools, ["read", "grep"]);
  const verification = routeSubagentTarget(
    { ...defaults, modelMode: "model", provider: "p", modelId: "fast", effort: "default" } as never,
    {},
    "verification",
    tools,
  );
  assert.equal(verification.thinkingLevel, "low");
  assert.equal(verification.model?.modelId, "fast");
});

await test("research handoff is bounded and carries constraints + report format", () => {
  const longTask = "T".repeat(4000);
  const card = buildResearchHandoff({
    task: longTask,
    evidence: ["src/a.ts:10", "src/b.ts"],
    reportFormat: "bullet list with file:line",
    budgetTokens: 500,
  });
  assert.ok(card.length <= RESEARCH_HANDOFF_CHARS + 30);
  assert.match(card, /read-only: no writes, no shell, no nested delegation/);
  assert.match(card, /src\/a\.ts:10/);
  assert.match(card, /bullet list with file:line/);
  assert.match(card, /about 500 tokens/);
  assert.doesNotMatch(card, /T{1200}/);
});
