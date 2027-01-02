import assert from "node:assert/strict";
import test from "node:test";
import { goalExtension } from "../dist/goal.js";

type Entry = { type: string; customType?: string; data?: unknown };
type Result = {
  isError?: boolean;
  content?: { type: string; text?: string }[];
  continue?: boolean;
  entries?: { type: string; customType?: string; content?: string }[];
};
type Handler = (event: unknown, ctx: Context) => Result | void | Promise<Result | void>;
type Command = { handler(args: string, ctx: Context): Promise<void> };
type Context = {
  sessionManager: { getBranch: () => Entry[] };
  abort(): void;
  ui: { notify(message: string, level?: string): void };
  model: unknown;
};
const localModel = { baseUrl: "http://127.0.0.1:1234/v1" };

async function setup() {
  const hooks = new Map<string, Handler>();
  const commands = new Map<string, Command>();
  const entries: Entry[] = [];
  await goalExtension({
    on(event: string, handler: Handler) {
      hooks.set(event, handler);
    },
    registerCommand(name: string, command: Command) {
      commands.set(name, command);
    },
    registerTool() {},
    appendEntry(type: string, data?: unknown) {
      entries.push({ type: "custom", customType: type, data });
    },
    getActiveTools: () => ["read"],
    setActiveTools() {},
    sendUserMessage() {},
  } as never);
  const ctx: Context = {
    sessionManager: { getBranch: () => entries },
    abort() {},
    ui: { notify() {} },
    model: localModel,
  };
  return {
    hooks,
    commands,
    ctx,
    state: () =>
      [...entries].reverse().find((entry) => entry.customType === "pi-gui.goal.v1")?.data as
        { status?: string; reason?: string } | undefined,
  };
}

const reply = (text: string) => ({
  message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text }] },
});

await test("three identical tool-free replies block the goal instead of looping", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix the build", h.ctx);
  const settle = () => h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx);
  for (let turn = 0; turn < 3; turn++) {
    await h.hooks.get("message_end")!(reply("I have finished the task."), h.ctx);
    const result = (await settle()) as Result | undefined;
    if (turn < 2) {
      assert.equal(result?.continue, true, `turn ${turn} continues`);
      assert.equal(h.state()?.status, "active");
    } else {
      assert.equal(result, undefined, "no further continuation after the third identical reply");
      assert.equal(h.state()?.status, "blocked");
      assert.match(h.state()?.reason ?? "", /Repeated identical final reply 3 turns/);
    }
  }
});

await test("changing or tool-using replies are not treated as repeats", async () => {
  const h = await setup();
  await h.commands.get("goal")!.handler("Fix the build", h.ctx);
  const settle = () => h.hooks.get("agent_before_settle")!({ outcome: "completed" }, h.ctx);
  // A passing verification counts as progress and resets the no-progress counter,
  // so this test isolates the repeated-reply detector.
  const progress = async () =>
    h.hooks.get("tool_result")!({ toolName: "project_verify", isError: false }, h.ctx);
  // Three short but different replies: no threshold on length, no false positive.
  for (const text of ["A", "B", "C"]) {
    await h.hooks.get("message_end")!(reply(text), h.ctx);
    const result = (await settle()) as Result | undefined;
    assert.equal(result?.continue, true, `reply ${text} is not a repeat`);
    await progress();
  }
  // An identical reply twice, then a tool-calling turn breaks the streak.
  await h.hooks.get("message_end")!(reply("Working on it."), h.ctx);
  await progress();
  await h.hooks.get("message_end")!(reply("Working on it."), h.ctx);
  await progress();
  await h.hooks.get("message_end")!(
    {
      message: {
        role: "assistant",
        stopReason: "toolUse",
        content: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: "a" } }],
      },
    },
    h.ctx,
  );
  await h.hooks.get("message_end")!(reply("Working on it."), h.ctx);
  const result = (await settle()) as Result | undefined;
  assert.equal(result?.continue, true);
  assert.equal(h.state()?.status, "active");
});
