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

await test("exact local tool discovery loads the requested tool even when BM25 ranks another first", async () => {
  const { installToolSearchPreload } = await import("../dist/tool-search-preload.js");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  installToolSearchPreload({
    on: (name: string, handler: never) => handlers.set(name, handler),
    getAllTools: () => [
      { name: "project_verify", exposure: "deferred" },
      { name: "task_checklist", exposure: "deferred" },
      { name: "read", exposure: "direct" },
    ],
  } as never);
  const handler = handlers.get("tool_call")!;
  const event = { toolName: "tool_search", input: { query: "task_checklist" } };
  await handler(event, {
    model: {
      api: "openai-completions",
      baseUrl: "http://127.0.0.1:1234/v1",
      contextWindow: 131072,
    },
  });
  // project_verify outranks task_checklist in BM25 for this exact query; two slots
  // keep the named tool in the loaded set instead of silently returning only the other.
  assert.equal((event.input as { limit?: number }).limit, 2);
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

async function runPreloadConfig(config: string | undefined): Promise<{
  activated: string[][];
  notices: string[];
}> {
  const { mkdir, mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { installToolSearchPreload } = await import("../dist/tool-search-preload.js");
  const cwd = await mkdtemp(join(tmpdir(), "tool-search-config-"));
  if (config !== undefined) {
    await mkdir(join(cwd, ".pi"), { recursive: true });
    await writeFile(join(cwd, ".pi", "tool-search.json"), config);
  }
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const activated: string[][] = [];
  const pi = {
    on: (name: string, handler: never) => handlers.set(name, handler),
    getAllTools: () => [
      { name: "grep", exposure: "deferred", description: "Search project files", parameters: {} },
    ],
    getActiveTools: () => ["tool_search"],
    setActiveTools: (names: string[]) => activated.push(names),
  };
  installToolSearchPreload(pi as never);
  const notices: string[] = [];
  await handlers.get("before_agent_start")!(
    {},
    {
      cwd,
      model: {
        api: "openai-completions",
        baseUrl: "http://127.0.0.1:1234/v1",
        contextWindow: 32_768,
      },
      ui: { notify: (message: string) => notices.push(message) },
    },
  );
  return { activated, notices };
}

await test("a malformed preload config is reported once instead of failing silently", async () => {
  const { activated, notices } = await runPreloadConfig("{ not json");
  assert.deepEqual(activated, []);
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /not valid JSON/);
});

await test("an out-of-range preload percent is reported and skipped", async () => {
  for (const percent of [150, -5]) {
    const { activated, notices } = await runPreloadConfig(
      JSON.stringify({ preloadPercent: percent }),
    );
    assert.deepEqual(activated, []);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!, /outside 0-100/);
  }
  const nonNumeric = await runPreloadConfig(JSON.stringify({ preloadPercent: "high" }));
  assert.deepEqual(nonNumeric.activated, []);
  assert.match(nonNumeric.notices[0]!, /must be a number from 0 to 100/);
});

await test("preloadPercent 0 stays a silent opt-out and a valid percent preloads once", async () => {
  const disabled = await runPreloadConfig(JSON.stringify({ preloadPercent: 0 }));
  assert.deepEqual(disabled.activated, []);
  assert.deepEqual(disabled.notices, []);

  const enabled = await runPreloadConfig(JSON.stringify({ preloadPercent: 2 }));
  assert.deepEqual(enabled.activated, [["tool_search", "grep"]]);
  assert.deepEqual(enabled.notices, []);
});

await test("an exact deferred tool name is activated even with an explicit result limit", async () => {
  const { installToolSearchPreload } = await import("../dist/tool-search-preload.js");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  let active = ["tool_search"];
  const pi = {
    on: (name: string, handler: never) => handlers.set(name, handler),
    getAllTools: () => [
      { name: "project_verify", exposure: "deferred", description: "x", parameters: {} },
      { name: "task_checklist", exposure: "deferred", description: "y", parameters: {} },
    ],
    getActiveTools: () => active,
    setActiveTools: (names: string[]) => {
      active = names;
    },
  };
  installToolSearchPreload(pi as never);
  const event = { toolName: "tool_search", input: { query: "task_checklist", limit: 1 } };
  await handlers.get("tool_call")!(event, {
    model: { api: "openai-completions", baseUrl: "http://127.0.0.1:1234/v1", contextWindow: 32768 },
  });
  assert.deepEqual(active, ["tool_search", "task_checklist"]);
  assert.equal((event.input as { limit?: number }).limit, 1);
});
