import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
  isVerificationCommand,
  reportTokens,
  verificationLedgerExtension,
} from "../dist/verification-ledger.js";

type Handler = (event: unknown, ctx: unknown) => unknown;
type SettleResult = { continue?: boolean; entries?: { content?: string }[] } | undefined;

async function setup(branch: unknown[] = []) {
  const hooks = new Map<string, Handler>();
  await verificationLedgerExtension({
    on(name: string, handler: Handler) {
      hooks.set(name, handler);
    },
  } as unknown as Parameters<ExtensionFactory>[0]);
  const ctx = {
    model: { baseUrl: "http://127.0.0.1:47831/v1" },
    sessionManager: { getBranch: () => branch },
  };
  return {
    ctx,
    result: (event: unknown) => hooks.get("tool_result")!(event, ctx),
    settle: (outcome = "completed", canContinue = true) =>
      hooks.get("agent_before_settle")!(
        { outcome, context: { canContinue }, entries: [] },
        ctx,
      ) as SettleResult,
    reset: (messageType?: string) => hooks.get("before_agent_start")!({ messageType }, ctx),
  };
}

const assistantText = (text: string) => [
  { type: "message", message: { role: "assistant", content: [{ type: "text", text }] } },
];
const failedPlaywright = {
  toolName: "bash",
  input: { command: "pnpm exec playwright test tests/core/chat-progress.spec.ts" },
  isError: true,
  content: [],
};

await test("a normal final assistant response still receives a failed-check correction", async () => {
  const h = await setup(assistantText("Готово, все проверки прошли."));
  h.result(failedPlaywright);
  assert.equal(h.settle("completed", false)?.continue, true);
});

await test("a pending user decision shows the failed check without another model request", async () => {
  for (const [toolName, input] of [
    ["ask_user", {}],
    ["goal_status", { action: "blocked" }],
  ] as const) {
    const h = await setup(assistantText("Waiting for your decision."));
    h.result(failedPlaywright);
    h.result({ toolName, input, isError: false, content: [] });
    h.reset("custom");
    const result = h.settle("completed", false);
    assert.notEqual(result?.continue, true);
    assert.match(result?.entries?.[0]?.content ?? "", /Unresolved failed check/);
  }
});

await test("verification commands are recognised without catching exploratory misses", () => {
  for (const command of [
    "pnpm exec playwright test tests/core/chat-progress.spec.ts",
    "pnpm run build",
    "npx tsc --noEmit",
    "node --test test/thing.test.mts",
    "cargo test",
  ])
    assert.equal(isVerificationCommand(command), true, command);
  for (const command of ["notacommand", "Get-ChildItem src", "python - <<'PY'"])
    assert.equal(isVerificationCommand(command), false, command);
  assert.deepEqual(reportTokens("pnpm exec playwright test tests/core/chat-progress.spec.ts"), [
    "core",
    "chat-progress",
  ]);
});

await test("a failed check hidden behind a green unit run forces one more request", async () => {
  const h = await setup(
    assistantText("Все 519 unit-тестов прошли (3 пропущены). Пересобираю бандл."),
  );
  h.result(failedPlaywright);
  const settled = h.settle();
  assert.equal(settled?.continue, true);
  assert.match(settled?.entries?.[0]?.content ?? "", /Unresolved failed check/);
  assert.match(settled?.entries?.[0]?.content ?? "", /chat-progress/);
});

await test("a final report that admits the failure needs no nudge", async () => {
  const h = await setup(
    assistantText("2 core specs failed: chat-progress и queued-messages; фикс не готов."),
  );
  h.result(failedPlaywright);
  assert.equal(h.settle(), undefined);
});

await test("a final report that names a pre-existing baseline needs no nudge", async () => {
  const h = await setup(
    assistantText("Тест cart — pre-existing baseline, не связан с задачей и не исправлялся."),
  );
  h.result({
    toolName: "bash",
    input: { command: "npm test" },
    isError: true,
    content: [],
  });
  assert.equal(h.settle(), undefined);
});

await test("a successful rerun clears the failure", async () => {
  const h = await setup(assistantText("Test run complete."));
  h.result(failedPlaywright);
  h.result({ ...failedPlaywright, isError: false });
  assert.equal(h.settle(), undefined);
});

await test("non-verification failures and aborted runs do not trigger the ledger", async () => {
  const h = await setup(assistantText("All good."));
  h.result({ toolName: "bash", input: { command: "notacommand" }, isError: true, content: [] });
  assert.equal(h.settle(), undefined);
  h.result(failedPlaywright);
  assert.equal(h.settle("aborted"), undefined);
});

await test("the ledger nudges at most twice per run and resets with the next run", async () => {
  const h = await setup(assistantText("Готово."));
  h.result(failedPlaywright);
  assert.equal(h.settle()?.continue, true);
  assert.equal(h.settle()?.continue, true);
  assert.equal(h.settle(), undefined, "a third nudge would only add latency");
  h.reset();
  h.result(failedPlaywright);
  assert.equal(h.settle()?.continue, true);
});
