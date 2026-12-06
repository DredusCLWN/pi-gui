import assert from "node:assert/strict";
import test from "node:test";

await test("small local windows load one implicit generic search result; explicit limits and large/cloud routes remain intact", async () => {
  const { installToolSearchPreload } = await import("../dist/tool-search-preload.js");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  installToolSearchPreload({
    on: (name: string, handler: never) => handlers.set(name, handler),
    getAllTools: () => [],
  } as never);
  const handler = handlers.get("tool_call")!;
  for (const [contextWindow, baseUrl, expected] of [
    [12288, "http://127.0.0.1:1235/v1", 1],
    [32768, "http://127.0.0.1:1235/v1", undefined],
    [12288, "https://cloud.example.invalid/v1", undefined],
  ] as const) {
    const event = {
      toolName: "tool_search",
      input: { query: "files check file content" } as { query: string; limit?: number },
    };
    await handler(event, { model: { api: "openai-completions", baseUrl, contextWindow } });
    assert.equal(event.input.limit, expected);
  }
  const explicit = {
    toolName: "tool_search",
    input: { query: "files check file content", limit: 3 },
  };
  await handler(explicit, {
    model: { api: "openai-completions", baseUrl: "http://127.0.0.1:1235/v1", contextWindow: 12288 },
  });
  assert.equal(explicit.input.limit, 3);
});

await test("exact local tool discovery loads one requested tool without broad unrelated schemas", async () => {
  const { installToolSearchPreload } = await import("../dist/tool-search-preload.js");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  installToolSearchPreload({
    on: (name: string, handler: never) => handlers.set(name, handler),
    getAllTools: () => [{ name: "task_checklist", exposure: "deferred" }],
  } as never);
  const handler = handlers.get("tool_call");
  assert.ok(handler);
  const ctx = { model: { api: "openai-completions", baseUrl: "http://127.0.0.1:1234/v1" } };
  const event = { toolName: "tool_search", input: { query: "task_checklist" } };
  await handler(event, ctx);
  assert.equal((event.input as { limit?: number }).limit, 1);
  const qualified = { toolName: "tool_search", input: { query: "task_checklist checks" } };
  await handler(qualified, ctx);
  assert.equal((qualified.input as { limit?: number }).limit, 1);
  const explicit = { toolName: "tool_search", input: { query: "task_checklist", limit: 5 } };
  await handler(explicit, ctx);
  assert.equal(explicit.input.limit, 5);
});

await test("preloads deferred tools partially up to the configured context budget", async () => {
  const { selectDeferredToolPreload } = await import("../dist/tool-search-preload.js");
  const grep = {
    name: "grep",
    exposure: "deferred",
    description: "Search project files",
    parameters: {},
  } as const;
  const mcp = { ...grep, name: "mcp__docs__lookup", description: "x".repeat(2400) };
  const recovery = { ...grep, name: "transcript_output" };
  assert.deepEqual(selectDeferredToolPreload([grep, recovery], [], 8192, 2), ["grep"]);
  assert.deepEqual(selectDeferredToolPreload([grep, mcp], [], 8192, 2), ["grep"]);
  assert.deepEqual(selectDeferredToolPreload([mcp, grep], [], 8192, 2), ["grep"]);
  assert.deepEqual(selectDeferredToolPreload([grep, mcp], [], 8192, 15), [
    "grep",
    "mcp__docs__lookup",
  ]);
  assert.deepEqual(selectDeferredToolPreload([grep], ["grep"], 8192, 2), []);
  assert.deepEqual(selectDeferredToolPreload([grep], [], 8192, 0), []);
});
