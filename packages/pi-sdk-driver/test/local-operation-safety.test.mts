import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localOperationSafetyExtension } from "../dist/local-operation-safety.js";

await test("local-only operations deny outside paths and unapproved host commands", async () => {
  const prior = process.env.PI_GUI_LOCAL_ONLY;
  process.env.PI_GUI_LOCAL_ONLY = "1";
  try {
    const root = await mkdtemp(join(tmpdir(), "pi-operation-policy-"));
    const outside = await mkdtemp(join(tmpdir(), "pi-outside-policy-"));
    await mkdir(join(root, "src"));
    await symlink(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
    const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
    await localOperationSafetyExtension({
      on(name: string, fn: unknown) {
        hooks.set(name, fn as never);
      },
    } as never);
    const ctx = {
      cwd: root,
      model: { baseUrl: "http://localhost:1234/v1" },
      hasUI: true,
      ui: { confirm: async () => false },
    };
    for (const path of ["../escape.txt", join(outside, "escape.txt"), "linked/escape.txt"]) {
      const result = await hooks.get("tool_call")!(
        { toolName: "write", toolCallId: path, input: { path } },
        ctx,
      );
      assert.equal((result as { block?: boolean })?.block, true);
    }
    assert.equal(
      await hooks.get("tool_call")!(
        { toolName: "write", toolCallId: "safe", input: { path: "src/new.txt" } },
        ctx,
      ),
      undefined,
    );
    const command = { toolName: "bash", toolCallId: "shell", input: { command: "node task.js" } };
    assert.equal(((await hooks.get("tool_call")!(command, ctx)) as { block: boolean }).block, true);
    assert.equal(
      await hooks.get("tool_call")!(command, { ...ctx, ui: { confirm: async () => true } }),
      undefined,
    );
    assert.equal(
      ((await hooks.get("tool_call")!(command, { ...ctx, hasUI: false })) as { block: boolean })
        .block,
      true,
    );
  } finally {
    if (prior === undefined) delete process.env.PI_GUI_LOCAL_ONLY;
    else process.env.PI_GUI_LOCAL_ONLY = prior;
  }
});

await test("local shell commands get a default deadline while explicit deadlines are preserved", async () => {
  const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await localOperationSafetyExtension({
    on(name: string, fn: unknown) {
      hooks.set(name, fn as unknown as (e: unknown, c: unknown) => unknown);
    },
  } as unknown as Parameters<typeof localOperationSafetyExtension>[0]);
  const ctx = { model: { baseUrl: "http://127.0.0.1:8080/v1" } };
  const command = { toolName: "bash", toolCallId: "one", input: { command: "npm test" } };
  assert.equal(hooks.get("tool_call")!(command, ctx), undefined);
  assert.equal((command.input as { timeout?: number }).timeout, 300);
  const explicit = {
    toolName: "powershell",
    toolCallId: "two",
    input: { command: "cargo build", timeout: 900 },
  };
  hooks.get("tool_call")!(explicit, ctx);
  assert.equal(explicit.input.timeout, 900);
  assert.match(
    JSON.stringify(hooks.get("tool_call")!({ ...explicit, input: { timeout: -1 } }, ctx)),
    /timeout/,
  );
});

await test("workspace metadata distinguishes unknown coverage from confirmed changes", async () => {
  const prior = process.env.PI_GUI_LOCAL_ONLY;
  process.env.PI_GUI_LOCAL_ONLY = "1";
  try {
    const root = await mkdtemp(join(tmpdir(), "pi-workspace-confidence-"));
    const cwd = join(root, "project");
    const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
    await localOperationSafetyExtension({
      on(name: string, handler: never) {
        hooks.set(name, handler);
      },
    } as never);
    const ctx = {
      cwd,
      model: { baseUrl: "http://localhost:8080/v1" },
      hasUI: true,
      ui: { confirm: async () => true },
    };
    async function compare(id: string, mutate?: () => Promise<void>) {
      await hooks.get("tool_call")!(
        { toolName: "bash", toolCallId: id, input: { command: "Get-Date" } },
        ctx,
      );
      await mutate?.();
      const result = (await hooks.get("tool_result")!(
        { toolName: "bash", toolCallId: id, details: {} },
        ctx,
      )) as {
        details: {
          piGuiWorkspace: { changed: boolean; changeState: string; fingerprint?: string };
        };
      };
      return result.details.piGuiWorkspace;
    }
    assert.deepEqual(await compare("missing"), { changed: true, changeState: "unknown" });
    const created = await compare("created", async () => {
      await mkdir(cwd);
      await writeFile(join(cwd, "source.ts"), "export const value = 1;\n");
    });
    assert.equal(created.changeState, "unknown");
    assert.equal(created.changed, true);
    assert.ok(created.fingerprint);
    assert.equal((await compare("same")).changeState, "unchanged");
    assert.equal(
      (
        await compare("edit", () =>
          writeFile(join(cwd, "source.ts"), "export const value = 200;\n"),
        )
      ).changeState,
      "changed",
    );
  } finally {
    if (prior === undefined) delete process.env.PI_GUI_LOCAL_ONLY;
    else process.env.PI_GUI_LOCAL_ONLY = prior;
  }
});

await test("operation duration is persisted without changing text or structured output", async () => {
  const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await localOperationSafetyExtension({
    on(name: string, fn: unknown) {
      hooks.set(name, fn as unknown as (e: unknown, c: unknown) => unknown);
    },
  } as unknown as Parameters<typeof localOperationSafetyExtension>[0]);
  const ctx = { model: { baseUrl: "http://localhost:8080/v1" } };
  hooks.get("tool_call")!({ toolName: "read", toolCallId: "r", input: {} }, ctx);
  const result = (await hooks.get("tool_result")!(
    {
      toolCallId: "r",
      details: { original: 1 },
      content: [{ type: "text", text: "original output" }],
      structuredContent: { original: true },
    },
    ctx,
  )) as { details: { original: number; piGuiOperation: { durationMs: number } } };
  assert.equal(result.details.original, 1);
  assert.ok(result.details.piGuiOperation.durationMs >= 0);
  assert.equal("content" in result, false);
});
