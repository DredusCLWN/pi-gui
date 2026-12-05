import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionFactory, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { visionHelperExtension, visionImageDigest } from "../dist/vision-helper.js";

const image = { type: "image" as const, data: "aGVsbG8=", mimeType: "image/png" };
type Handler = (event: unknown, ctx: unknown) => Promise<{ messages?: unknown[] } | undefined>;
async function setup(
  analyze: (image: typeof image, question: string, signal?: AbortSignal) => Promise<string>,
) {
  const hooks = new Map<string, Handler>();
  const tools: ToolDefinition[] = [];
  await visionHelperExtension(analyze)({
    on: (name: string, handler: Handler) => hooks.set(name, handler),
    registerTool: (tool: ToolDefinition) => tools.push(tool),
  } as unknown as Parameters<ExtensionFactory>[0]);
  const messages = [
    { role: "user", content: [{ type: "text", text: "What is shown?" }, image], timestamp: 0 },
  ];
  const ctx = {
    model: { input: ["text"] },
    sessionManager: {
      getBranch: () => [{ id: "user-image", type: "message", message: messages[0] }],
    },
    ui: { notify() {} },
  };
  return { hooks, tools, messages, ctx };
}
await test("text models receive bounded image descriptions while originals remain untouched", async () => {
  let calls = 0;
  const h = await setup(async () => {
    calls++;
    return "A red square.";
  });
  const before = JSON.stringify(h.messages);
  const result = await h.hooks.get("context")!({ messages: h.messages }, h.ctx);
  assert.match(JSON.stringify(result), /A red square/);
  assert.doesNotMatch(JSON.stringify(result), /aGVsbG8=/);
  assert.match(JSON.stringify(result), /user-image/);
  assert.equal(JSON.stringify(h.messages), before);
  await h.hooks.get("context")!({ messages: h.messages }, h.ctx);
  assert.equal(calls, 1, "success is cached per image");
});
await test("native vision models bypass the helper entirely", async () => {
  const h = await setup(async () => {
    throw new Error("must not run");
  });
  assert.equal(
    await h.hooks.get("context")!(
      { messages: h.messages },
      { ...h.ctx, model: { input: ["text", "image"] } },
    ),
    undefined,
  );
});

await test("frame-bound Computer Use analysis is reused once and mismatched pixels are reanalysed", async () => {
  let calls = 0;
  const h = await setup(async () => {
    calls++;
    return "fresh analysis";
  });
  const message = {
    role: "toolResult",
    toolName: "computer_use",
    toolCallId: "gui",
    content: [image, { type: "text", text: "already analysed" }],
    isError: false,
    timestamp: 0,
    details: {
      visionHelper: { imageHash: visionImageDigest(image), description: "already analysed" },
    },
  };
  const original = JSON.stringify(message);
  const projected = await h.hooks.get("context")!({ messages: [message] }, h.ctx);
  assert.equal(calls, 0);
  const content = (projected?.messages?.[0] as { content: unknown[] }).content;
  assert.equal(content.length, 1);
  assert.equal(JSON.stringify(message), original);
  await h.hooks.get("context")!(
    { messages: [{ ...message, content: [{ ...image, data: "other-pixels" }] }] },
    h.ctx,
  );
  assert.equal(calls, 1);
});
await test("helper errors are explicit and retryable; cancellation is not hidden", async () => {
  let fail = true;
  const h = await setup(async () => {
    if (fail) throw new Error("backend unavailable");
    return "Recovered";
  });
  assert.match(
    JSON.stringify(await h.hooks.get("context")!({ messages: h.messages }, h.ctx)),
    /unavailable/,
  );
  fail = false;
  assert.match(
    JSON.stringify(await h.hooks.get("context")!({ messages: h.messages }, h.ctx)),
    /Recovered/,
  );
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    h.hooks.get("context")!({ messages: h.messages }, { ...h.ctx, signal: abort.signal }),
  );
});
await test("a saved image can be reanalysed with a specific question", async () => {
  const h = await setup(async (_image, question) => `Answer: ${question}`);
  const tool = h.tools.find((t) => t.name === "analyze_image");
  assert.ok(tool);
  const result = await tool.execute(
    "call",
    { id: "user-image", question: "Read the error" },
    undefined,
    undefined,
    h.ctx as never,
  );
  assert.match(JSON.stringify(result), /Read the error/);
  await assert.rejects(
    tool.execute("call", { id: "wrong", question: "Read" }, undefined, undefined, h.ctx as never),
  );
});

await test("only the latest two new images are analysed and descriptions are bounded", async () => {
  let calls = 0;
  const h = await setup(async () => {
    calls++;
    return "x".repeat(8000);
  });
  const messages = Array.from({ length: 5 }, (_, i) => ({
    role: "user",
    content: [{ ...image, data: `image-${i}` }],
    timestamp: i,
  }));
  const result = await h.hooks.get("context")!({ messages }, h.ctx);
  assert.equal(calls, 2);
  assert.match(JSON.stringify(result), /Older image omitted/);
  assert.ok(JSON.stringify(result).length < 10_000);
});
