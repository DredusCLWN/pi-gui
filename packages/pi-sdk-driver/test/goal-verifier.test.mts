import assert from "node:assert/strict";
import test from "node:test";
import { createGoalExtension, type GoalVerifier } from "../dist/goal.js";
import { runProjectCheck } from "../dist/project-verification.js";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

interface Entry {
  type?: string;
  customType?: string;
  data?: unknown;
  message?: unknown;
}
interface HandlerResult {
  continue?: boolean;
  entries?: { type?: string; customType?: string; content?: string }[];
  isError?: boolean;
  content?: { type?: string; text?: string }[];
}
type Context = {
  sessionManager: { getBranch(): Entry[] };
  abort(): void;
  ui: { notify(message: string): void };
  model?: unknown;
};
type Handler = (
  event: unknown,
  ctx: Context,
) => HandlerResult | void | Promise<HandlerResult | void>;
type Command = { handler(args: string, ctx: Context): Promise<void> };
type Tool = {
  execute(
    id: string,
    args: unknown,
    signal: undefined,
    update: undefined,
    ctx: Context,
  ): Promise<HandlerResult>;
};

const model = { baseUrl: "http://127.0.0.1:1234/v1", provider: "local", id: "m" };

async function setup(verify?: GoalVerifier) {
  const branch: Entry[] = [];
  const hooks = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const tools = new Map<string, Tool>();
  const prompts: string[] = [];
  let activeTools = ["read", "tool_search"];
  const extension = createGoalExtension(verify ? { verify } : {});
  await extension({
    on: (name: string, handler: Handler) => hooks.set(name, handler),
    getActiveTools: () => activeTools,
    setActiveTools: (names: string[]) => {
      activeTools = names;
    },
    registerCommand: (name: string, command: Command) => commands.set(name, command),
    registerTool: (tool: Tool & { name: string }) => tools.set(tool.name, tool),
    appendEntry: (customType: string, data: unknown) =>
      branch.push({ type: "custom", customType, data }),
    sendUserMessage: (text: string) => prompts.push(text),
  } as unknown as Parameters<ExtensionFactory>[0]);
  const ctx: Context = {
    sessionManager: { getBranch: () => branch },
    abort() {},
    ui: { notify() {} },
    model,
  };
  return { branch, hooks, commands, tools, prompts, ctx };
}

const state = (h: Awaited<ReturnType<typeof setup>>) =>
  h.branch.filter((e) => e.customType === "pi-gui.goal.v1").at(-1)?.data as
    | {
        status?: string;
        reason?: string;
        verifyCheck?: string;
        verifyPassedAt?: string;
        objective?: string;
      }
    | undefined;

async function verifyCriterion(h: Awaited<ReturnType<typeof setup>>, id: string) {
  const branch = h.branch;
  branch.push({
    type: "custom",
    customType: "pi-gui.readiness.v1",
    data: {
      taskId: "goal-verify",
      requestId: "goal-verify",
      criteria: [{ id, check: "criterion", status: "verified" }],
    },
  });
}

await test("goal verifier binds verify:<check>, blocks complete until it passes, and passes evidence to the next turn", async () => {
  let calls = 0;
  const h = await setup(async (check) => {
    calls++;
    return {
      success: calls > 1,
      command: `node ${check}`,
      output: calls === 1 ? "failing assertion at src/cart.js:12" : "all tests passed",
    };
  });
  await h.commands.get("goal")!.handler("verify:test Fix the cart", h.ctx);
  assert.equal(state(h)?.status, "active");
  assert.equal(state(h)?.verifyCheck, "test");
  assert.equal(state(h)?.objective, "Fix the cart");
  assert.match(h.prompts[0] ?? "", /verify:test/);

  // Negative scenario: verifier fails on the natural stop point.
  const failed = (await h.hooks.get("agent_before_settle")!(
    { outcome: "completed" },
    h.ctx,
  )) as HandlerResult;
  assert.equal(failed.continue, true);
  assert.equal(calls, 1);
  const evidence = failed.entries?.[0]?.content ?? "";
  assert.match(evidence, /verifier/i);
  assert.match(evidence, /FAILED/i);
  assert.match(evidence, /failing assertion at src\/cart\.js:12/);
  assert.equal(state(h)?.verifyPassedAt, undefined);

  // Positive scenario: the second verifier run passes, is recorded, and complete
  // is no longer blocked by the verifier (only by the missing checklist).
  await verifyCriterion(h, "c1");
  const afterPass = (await h.tools
    .get("goal_status")!
    .execute("complete", { action: "complete" }, undefined, undefined, h.ctx)) as HandlerResult;
  assert.ok(state(h)?.verifyPassedAt, "passing verifier run is recorded on the goal");
  assert.equal(calls, 2);
  const text = afterPass.content?.[0]?.text ?? "";
  assert.doesNotMatch(text, /Goal verifier failed/);
  assert.match(text, /record task_checklist/i);
});

await test("a failing goal verifier rejects goal_status complete with its evidence", async () => {
  const h = await setup(async () => ({
    success: false,
    command: "node --test",
    output: "not all tests passed: 2 failing",
  }));
  await h.commands.get("goal")!.handler("verify:test Fix the cart", h.ctx);
  await verifyCriterion(h, "c1");
  const res = (await h.tools
    .get("goal_status")!
    .execute("complete", { action: "complete" }, undefined, undefined, h.ctx)) as HandlerResult & {
    isError?: boolean;
  };
  assert.equal(res.isError, true);
  const text = res.content?.[0]?.text ?? "";
  assert.match(text, /Goal verifier failed/);
  assert.match(text, /2 failing/);
  assert.equal(state(h)?.verifyPassedAt, undefined);
});

await test("a verifier that cannot start blocks the goal instead of looping", async () => {
  const h = await setup(async () => ({
    success: false,
    command: "",
    output: "",
    setupError: "test is not declared in package.json",
  }));
  await h.commands.get("goal")!.handler("verify:test Fix the cart", h.ctx);
  const settled = (await h.hooks.get("agent_before_settle")!(
    { outcome: "completed" },
    h.ctx,
  )) as HandlerResult;
  assert.equal(settled, undefined, "no continuation is requested");
  assert.equal(state(h)?.status, "blocked");
  assert.match(state(h)?.reason ?? "", /could not start/i);
  assert.match(state(h)?.reason ?? "", /test is not declared/);
});

await test("runProjectCheck reports a setup error for an undeclared check without starting a shell", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-goal-verify-"));
  try {
    await writeFile(join(root, "package.json"), JSON.stringify({ scripts: { build: "tsc" } }));
    const missing = await runProjectCheck({
      root,
      check: "test",
      ctx: {},
      callId: "goal-verify-missing",
    });
    assert.equal(missing.success, false);
    assert.match(missing.setupError ?? "", /not declared in package\.json/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
