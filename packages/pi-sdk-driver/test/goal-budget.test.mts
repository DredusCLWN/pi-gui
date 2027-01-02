import assert from "node:assert/strict";
import test from "node:test";
import { createGoalExtension, goalExtension } from "../dist/goal.js";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

type Entry = { type: string; customType?: string; data?: unknown };
type Result = {
  isError?: boolean;
  content?: { type: string; text?: string }[];
  continue?: boolean;
  entries?: { type: string; customType?: string; content?: string }[];
};
type Handler = (event: unknown, ctx: Context) => Result | void | Promise<Result | void>;
type Command = { handler(args: string, ctx: Context): Promise<void> };
type Tool = {
  execute(
    id: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    update?: unknown,
    ctx?: Context,
  ): Promise<{ isError?: boolean; content?: { type: string; text?: string }[] }>;
};
type Context = {
  sessionManager: { getBranch: () => Entry[]; getSessionId?: () => string };
  abort(): void;
  ui: { notify(message: string, level?: string): void };
  model: unknown;
};
const localModel = { baseUrl: "http://127.0.0.1:1234/v1" };

async function setup(branch: Entry[] = []) {
  const hooks = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const tools = new Map<string, Tool>();
  const notices: string[] = [];
  let activeTools = ["read"];
  await goalExtension({
    on: (name: string, handler: Handler) => hooks.set(name, handler),
    getActiveTools: () => activeTools,
    setActiveTools: (names: string[]) => {
      activeTools = names;
    },
    registerCommand: (name: string, command: Command) => commands.set(name, command),
    registerTool: (tool: Tool & { name: string }) => tools.set(tool.name, tool),
    appendEntry: (customType: string, data: unknown) =>
      branch.push({ type: "custom", customType, data }),
    sendUserMessage: () => {},
  } as unknown as Parameters<ExtensionFactory>[0]);
  const ctx: Context = {
    sessionManager: { getBranch: () => branch },
    abort() {},
    ui: { notify: (message) => notices.push(message) },
    model: localModel,
  };
  return {
    hooks,
    commands,
    tools,
    notices,
    ctx,
    branch,
    state: () =>
      branch.filter((entry) => entry.customType === "pi-gui.goal.v1").at(-1)?.data as
        Record<string, unknown> | undefined,
  };
}

const settle = (h: Awaited<ReturnType<typeof setup>>) =>
  h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx) as Promise<Result | void>;

const usageMessage = (input: number, output: number, cacheRead: number) => ({
  message: { role: "assistant", usage: { input, output, cacheRead, cacheWrite: 0 } },
});

await test("goal parses tokens: and deadline: tokens and rejects invalid values", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("tokens:50000 Fix the build", h.ctx);
  assert.equal(h.state()?.tokenBudget, 50000);
  assert.equal(h.state()?.tokensUsed, 0);
  assert.equal(h.state()?.objective, "Fix the build");

  await h.commands.get("goal")!.handler("deadline:+30m Ship it", h.ctx);
  assert.ok(typeof h.state()?.deadlineAt === "number");
  assert.ok((h.state()?.deadlineAt as number) > Date.now());

  await h.commands.get("goal")!.handler("tokens:0 Bad", h.ctx);
  assert.match(h.notices.at(-1) ?? "", /tokens:<positive integer>/);

  await h.commands.get("goal")!.handler("deadline:not-a-date Bad", h.ctx);
  assert.match(h.notices.at(-1) ?? "", /deadline:/);

  await h.commands.get("goal")!.handler("deadline:2000-01-01T00:00:00Z Past", h.ctx);
  assert.match(h.notices.at(-1) ?? "", /future/);
});

await test("token budget accumulates Pi usage and gives exactly one wrap-up turn", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("tokens:1000 Fix it", h.ctx);
  await h.hooks.get("before_agent_start")!(
    { messageType: "user", prompt: "go", systemPromptOptions: { appendSystemPrompt: "" } },
    h.ctx,
  );
  // 400 (input+cacheWrite) + 100 output + 200 cacheRead = 700 used.
  await h.hooks.get("message_end")!(usageMessage(400, 100, 200), h.ctx);
  assert.equal(h.state()?.tokensUsed, 700);
  assert.equal(h.state()?.tokensFromCache, 200);
  const first = await settle(h);
  assert.equal(first?.continue, true);
  assert.equal(first?.entries?.[0]?.customType, "pi-gui.goal-continuation");

  // Exhausts the budget: 700 + 400 = 1100 >= 1000.
  await h.hooks.get("message_end")!(usageMessage(300, 50, 50), h.ctx);
  assert.equal(h.state()?.tokensUsed, 1100);
  const wrapUp = await settle(h);
  assert.equal(wrapUp?.continue, true);
  assert.equal(wrapUp?.entries?.[0]?.customType, "pi-gui.goal-budget-up");
  assert.match(wrapUp?.entries?.[0]?.content ?? "", /Token budget exhausted \(1100\/1000\)/);
  assert.match(wrapUp?.entries?.[0]?.content ?? "", /Do not call goal_status complete/);
  assert.equal(h.state()?.budgetFinalTurn, true);
  assert.equal(h.state()?.status, "active");
  assert.equal(h.state()?.verifyPassedAt, undefined);

  // Tool calls are blocked during the wrap-up turn.
  const blocked = h.hooks.get("tool_call")!(
    { toolName: "bash", input: { command: "npm test" } },
    h.ctx,
  ) as {
    block?: boolean;
  };
  assert.equal(blocked?.block, true);

  // After the wrap-up turn the goal pauses as budget-exhausted, never completes itself.
  assert.equal(await settle(h), undefined);
  assert.equal(h.state()?.status, "paused");
  assert.equal(h.state()?.pauseKind, "budget");
  assert.match(String(h.state()?.reason), /Token budget exhausted/);
});

await test("wall-clock deadline is independent from the timer and gives one wrap-up turn", async () => {
  const original = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  try {
    const h = await setup();
    await h.commands
      .get("goal")!
      .handler(`deadline:${new Date(now + 60_000).toISOString()} Ship it`, h.ctx);
    assert.equal(h.state()?.deadlineAt, now + 60_000);
    assert.equal(h.state()?.timeLimitMs, undefined);
    await h.hooks.get("before_agent_start")!(
      { messageType: "user", prompt: "go", systemPromptOptions: { appendSystemPrompt: "" } },
      h.ctx,
    );
    const alive = await settle(h);
    assert.equal(alive?.continue, true);
    assert.equal(alive?.entries?.[0]?.customType, "pi-gui.goal-continuation");
    now += 61_000;
    const wrapUp = await settle(h);
    assert.equal(wrapUp?.continue, true);
    assert.equal(wrapUp?.entries?.[0]?.customType, "pi-gui.goal-budget-up");
    assert.match(wrapUp?.entries?.[0]?.content ?? "", /Wall-clock deadline reached/);
    assert.equal(await settle(h), undefined);
    assert.equal(h.state()?.status, "paused");
    assert.equal(h.state()?.pauseKind, "budget");
    assert.match(String(h.state()?.reason), /deadline/i);
  } finally {
    Date.now = original;
  }
});

await test("system prompt stays byte-identical across turns of an unchanged active goal", async () => {
  const original = Date.now;
  let now = 1_800_000_000_000;
  Date.now = () => now;
  try {
    const h = await setup();
    await h.commands.get("goal")!.handler("24.00 Fix it tokens:100000 deadline:+30m", h.ctx);
    const prompts: string[] = [];
    for (let turn = 0; turn < 3; turn += 1) {
      const event = {
        messageType: "user",
        prompt: "continue",
        systemPromptOptions: { appendSystemPrompt: "" },
      };
      await h.hooks.get("before_agent_start")!(event, h.ctx);
      prompts.push(event.systemPromptOptions.appendSystemPrompt);
      await h.hooks.get("message_end")!(usageMessage(100 + turn, 10, 5), h.ctx);
      now += 5_000;
      const settled = await settle(h);
      assert.equal(settled?.continue, true);
    }
    assert.equal(new Set(prompts).size, 1, "system prompt must not change between turns");
    const baseline = prompts[0]!;
    assert.match(baseline, /Active user goal: Fix it/);
    assert.doesNotMatch(baseline, /Tokens used|Deadline|remaining|tokens:\d|\d{4}-\d{2}-\d{2}/);
    // Changing counters live in the state card, not in the system prompt.
    // (100+10+5) + (101+10+5) + (102+10+5) = 348 raw tokens across three turns.
    assert.equal(h.state()?.tokensUsed, 348);
  } finally {
    Date.now = original;
  }
});

await test("goal without budgets never auto-completes and keeps timer behavior", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Plain goal", h.ctx);
  assert.equal(h.state()?.tokenBudget, undefined);
  assert.equal(h.state()?.deadlineAt, undefined);
  await h.hooks.get("message_end")!(usageMessage(5000, 500, 0), h.ctx);
  assert.equal(h.state()?.tokensUsed, undefined);
  const continued = await settle(h);
  assert.equal(continued?.continue, true);
  assert.equal(continued?.entries?.[0]?.customType, "pi-gui.goal-continuation");
  assert.equal(h.state()?.status, "active");
});

void createGoalExtension;
