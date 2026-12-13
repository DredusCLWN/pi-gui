import assert from "node:assert/strict";
import test from "node:test";
import { goalExtension } from "../dist/goal.js";
import { updateTaskReadiness } from "../dist/task-readiness.js";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

interface Entry {
  id?: string;
  type?: string;
  customType?: string;
  data?: unknown;
  message?: unknown;
}
interface Result {
  continue?: boolean;
  isError?: boolean;
}
type Context = { sessionManager: { getBranch(): Entry[] }; abort(): void; ui: { notify(): void } };
type Handler = (event: unknown, ctx: Context) => Result | void | Promise<Result | void>;
type Command = { handler(args: string, ctx: Context): Promise<void> };
type Tool = {
  execute(
    id: string,
    args: unknown,
    signal: undefined,
    update: undefined,
    ctx: Context,
  ): Promise<Result>;
};
async function setup(branch: Entry[] = []) {
  const hooks = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const tools = new Map<string, Tool>();
  const prompts: string[] = [];
  let activeTools: string[] = ["read", "tool_search"];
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
    sendUserMessage: (text: string) => prompts.push(text),
  } as unknown as Parameters<ExtensionFactory>[0]);
  const ctx = { sessionManager: { getBranch: () => branch }, abort() {}, ui: { notify() {} } };
  return {
    hooks,
    commands,
    tools,
    prompts,
    ctx,
    branch,
    state: () =>
      branch.filter((entry) => entry.customType === "pi-gui.goal.v1").at(-1)?.data as
        { status?: string } | undefined,
  };
}

await test("goal is a native command and a model control tool", async () => {
  const h = await setup();
  assert.equal(h.commands.has("goal"), true);
  assert.equal(h.tools.has("goal_status"), true);
});

await test("goal starts, continues after an unsupported final, and pauses on Stop", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix the exporter", h.ctx);
  assert.equal(h.state()?.status, "active");
  assert.equal(h.prompts.length, 1);
  const next = await h.hooks.get("agent_before_settle")!(
    { outcome: "completed", context: { canContinue: false } },
    h.ctx,
  );
  assert.equal(next?.continue, true);
  await h.hooks.get("agent_settled")!({ aborted: true }, h.ctx);
  assert.equal(h.state()?.status, "paused");
  assert.equal(
    await h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx),
    undefined,
  );
});

await test("a persisted active goal waits for manual resume after reopening", async () => {
  const h = await setup([
    {
      type: "custom",
      customType: "pi-gui.goal.v1",
      data: { version: 1, id: "saved-goal", objective: "Fix it", status: "active" },
    },
  ]);
  await h.hooks.get("session_start")!({}, h.ctx);
  assert.equal(h.state()?.status, "paused");
  assert.equal(h.prompts.length, 0);
  await h.commands.get("goal")!.handler("resume", h.ctx);
  assert.equal(h.state()?.status, "active");
  assert.equal(h.prompts.length, 1);
});

await test("a goal cannot complete without verified criteria; explicit blocker stops it", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix it", h.ctx);
  const result = await h.tools
    .get("goal_status")!
    .execute("complete", { action: "complete" }, undefined, undefined, h.ctx);
  assert.equal(result.isError, true);
  assert.equal(h.state()?.status, "active");
  await h.tools
    .get("goal_status")!
    .execute(
      "block",
      { action: "blocked", reason: "Need user credentials" },
      undefined,
      undefined,
      h.ctx,
    );
  assert.equal(h.state()?.status, "blocked");
  await h.hooks.get("before_agent_start")!(
    { messageType: "custom", systemPromptOptions: { appendSystemPrompt: "" } },
    h.ctx,
  );
  assert.equal(h.state()?.status, "blocked");
});

await test("three continuations without tool progress become a visible blocker", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix it", h.ctx);
  for (let i = 0; i < 3; i++) {
    await h.hooks.get("tool_result")!({ toolName: "tool_search", isError: false }, h.ctx);
    await h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx);
  }
  assert.equal(h.state()?.status, "blocked");
});

await test("read-only goal completion requires criteria from this goal, not an earlier task", async () => {
  const h = await setup([
    { id: "old", type: "message", message: { role: "user", content: "Old task" } },
    {
      type: "custom",
      customType: "pi-gui.readiness.v1",
      data: {
        taskId: "old",
        requestId: "old",
        criteria: [
          {
            id: "report",
            check: "Report contents",
            status: "not_applicable",
            reason: "Read-only task; no executable check applies.",
          },
        ],
      },
    },
  ]);
  await h.commands.get("goal")!.handler("Read the marker", h.ctx);
  const tool = h.tools.get("goal_status")!;
  assert.equal(
    (await tool.execute("old", { action: "complete" }, undefined, undefined, h.ctx)).isError,
    true,
  );
  h.branch.push(
    { id: "new", type: "message", message: { role: "user", content: "Read the marker" } },
    {
      type: "custom",
      customType: "pi-gui.readiness.v1",
      data: {
        taskId: "new",
        requestId: "new",
        criteria: [
          {
            id: "report",
            check: "Report contents",
            status: "not_applicable",
            reason: "Read-only task; no executable check applies.",
          },
        ],
      },
    },
  );
  assert.notEqual(
    (await tool.execute("new", { action: "complete" }, undefined, undefined, h.ctx)).isError,
    true,
  );
  assert.equal(h.state()?.status, "complete");
  assert.equal(
    await h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx),
    undefined,
  );
});

await test("a coding goal rejects all-N/A and stale evidence, then accepts a fresh check", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix the build", h.ctx);
  h.branch.push(
    { type: "message", id: "goal-request", message: { role: "user", content: "Fix the build" } },
    {
      type: "message",
      message: { role: "toolResult", toolName: "write", isError: false, toolCallId: "write" },
    },
    {
      type: "custom",
      customType: "pi-gui.readiness.v1",
      data: {
        taskId: "goal-request",
        requestId: "goal-request",
        criteria: [
          {
            id: "build",
            check: "The project builds",
            status: "not_applicable",
            reason: "No verification is needed for this change.",
          },
        ],
      },
    },
  );
  const complete = () =>
    h.tools
      .get("goal_status")!
      .execute("complete", { action: "complete" }, undefined, undefined, h.ctx);
  assert.equal((await complete()).isError, true);
  const check = (id: string) => {
    h.branch.push(
      {
        type: "message",
        message: {
          role: "assistant",
          content: [
            { type: "toolCall", id, name: "bash", arguments: { command: "npm run build" } },
          ],
        },
      },
      {
        type: "message",
        message: { role: "toolResult", toolName: "bash", isError: false, toolCallId: id },
      },
    );
    h.branch.push({
      type: "custom",
      customType: "pi-gui.readiness.v1",
      data: updateTaskReadiness(h.branch, {
        resume: true,
        criteria: [
          {
            id: "build",
            check: "The project builds",
            status: "verified",
            evidence: id,
            reason: "npm run build passed.",
          },
        ],
      }),
    });
  };
  check("check-before-edit");
  h.branch.push({
    type: "message",
    message: { role: "toolResult", toolName: "edit", isError: false, toolCallId: "late-edit" },
  });
  assert.equal((await complete()).isError, true);
  check("check-after-edit");
  assert.notEqual((await complete()).isError, true);
  assert.equal(h.state()?.status, "complete");
});

await test("a user question suspends continuation until the next user answer", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Choose a color", h.ctx);
  await h.hooks.get("tool_result")!({ toolName: "ask_user", isError: false }, h.ctx);
  assert.equal(h.state()?.status, "blocked");
  await h.hooks.get("before_agent_start")!(
    { messageType: "custom", systemPromptOptions: { appendSystemPrompt: "" } },
    h.ctx,
  );
  assert.equal(h.state()?.status, "blocked");
  assert.equal(
    await h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx),
    undefined,
  );
  await h.hooks.get("before_agent_start")!(
    { systemPromptOptions: { appendSystemPrompt: "" }, prompt: "Blue" },
    h.ctx,
  );
  assert.equal(h.state()?.status, "active");
});

await test("reopening a question-blocked goal still requires manual resume", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Choose a color", h.ctx);
  await h.hooks.get("tool_result")!({ toolName: "ask_user", isError: false }, h.ctx);
  await h.hooks.get("session_start")!({}, h.ctx);
  assert.equal(h.state()?.status, "paused");
  await h.hooks.get("before_agent_start")!(
    { systemPromptOptions: { appendSystemPrompt: "" }, prompt: "Blue" },
    h.ctx,
  );
  assert.equal(h.state()?.status, "paused");
});

await test("overlong goals are rejected without silently losing requirements", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("x".repeat(8001), h.ctx);
  assert.equal(h.state(), undefined);
  assert.equal(h.prompts.length, 0);
});
