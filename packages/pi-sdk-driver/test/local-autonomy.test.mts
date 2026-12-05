import assert from "node:assert/strict";
import test from "node:test";
import { strataRecoveryExtension } from "../dist/local-autonomy.js";
import { limitRepeatedLocalTools } from "../dist/local-only.js";

async function hooks(factory: typeof strataRecoveryExtension) {
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await factory({
    on(name: string, handler: unknown) {
      handlers.set(name, handler as never);
    },
  } as never);
  return handlers;
}
const ctx = { model: { provider: "strata", baseUrl: "http://127.0.0.1:8080/v1" } };
await test("same shell failure is bounded across changed commands and successful reads, with other tools available", async () => {
  const h = await hooks(limitRepeatedLocalTools);
  let aborted = false;
  const context = {
    abort() {
      aborted = true;
    },
    ui: { notify() {} },
  };
  for (let i = 0; i < 3; i++) {
    await h.get("tool_result")!(
      {
        toolName: "bash",
        isError: true,
        content: [
          { type: "text", text: "WSL has no installed distributions. Run wsl.exe --install." },
        ],
      },
      context,
    );
    await h.get("tool_result")!(
      { toolName: "read", isError: false, content: [{ type: "text", text: `file ${i}` }] },
      context,
    );
  }
  await h.get("tool_result")!({ toolName: "write", isError: false, content: [] }, context);
  const blocked = await h.get("tool_call")!(
    { toolName: "bash", input: { command: "different command" } },
    context,
  );
  assert.equal((blocked as { block?: boolean })?.block, true);
  assert.equal(aborted, false);
  assert.equal(
    await h.get("tool_call")!(
      { toolName: "powershell", input: { command: "Get-ChildItem" } },
      context,
    ),
    undefined,
  );
  for (let i = 0; i < 2; i++)
    await h.get("tool_call")!({ toolName: "bash", input: { command: `blocked-${i}` } }, context);
  assert.equal(aborted, true);
  await h.get("before_agent_start")!({}, context);
  aborted = false;
  assert.equal(
    await h.get("tool_call")!(
      { toolName: "bash", input: { command: "retry after user continuation" } },
      context,
    ),
    undefined,
  );
  for (let i = 0; i < 3; i++)
    await h.get("tool_result")!(
      { toolName: "bash", isError: true, content: [{ type: "text", text: "Compilation failed" }] },
      context,
    );
  await h.get("tool_call")!({ toolName: "bash", input: { command: "blocked build" } }, context);
  await h.get("tool_result")!({ toolName: "edit", isError: false, content: [] }, context);
  assert.equal(
    await h.get("tool_call")!({ toolName: "bash", input: { command: "test after fix" } }, context),
    undefined,
  );
  for (let i = 0; i < 3; i++)
    await h.get("tool_result")!(
      { toolName: "bash", isError: true, content: [{ type: "text", text: "Compilation failed" }] },
      context,
    );
  for (let i = 0; i < 2; i++)
    await h.get("tool_call")!(
      { toolName: "bash", input: { command: `new failure-${i}` } },
      context,
    );
  assert.equal(aborted, false);
});
await test("known Strata failures enter native retry, but stop and unknown errors are preserved", async () => {
  const h = await hooks(strataRecoveryExtension);
  const event = {
    message: {
      role: "assistant",
      provider: "strata",
      stopReason: "error",
      errorMessage: "The engine stopped unexpectedly (exit code -15); the next request restarts it",
    },
  };
  for (let i = 0; i < 3; i++)
    assert.match(JSON.stringify(await h.get("message_end")!(event, ctx)), /server error/i);
  assert.equal(await h.get("message_end")!(event, ctx), undefined);
  assert.equal(
    await h.get("message_end")!({ message: { ...event.message, stopReason: "aborted" } }, ctx),
    undefined,
  );
  assert.equal(
    await h.get("message_end")!(
      { message: { ...event.message, errorMessage: "invalid API key" } },
      ctx,
    ),
    undefined,
  );
});
await test("one empty Strata final can retry without replaying a tool call", async () => {
  const h = await hooks(strataRecoveryExtension);
  const event = {
    message: {
      role: "assistant",
      provider: "strata",
      stopReason: "stop",
      content: [{ type: "thinking", thinking: "done" }],
    },
  };
  assert.match(JSON.stringify(await h.get("message_end")!(event, ctx)), /server error/i);
  assert.doesNotMatch(JSON.stringify(await h.get("message_end")!(event, ctx)), /server error/i);
  assert.equal(
    await h.get("message_end")!(
      { message: { ...event.message, content: [{ type: "toolCall", id: "one", name: "write" }] } },
      ctx,
    ),
    undefined,
  );
});
await test("long useful tool runs are allowed while repeated output without progress stops", async () => {
  const h = await hooks(limitRepeatedLocalTools);
  const progress = {
    abort() {
      throw new Error("Useful work must not be aborted");
    },
  };
  for (let i = 0; i < 200; i++) {
    assert.equal(
      await h.get("tool_call")!({ toolName: "read", input: { path: `source-${i}.ts` } }, progress),
      undefined,
    );
    await h.get("tool_result")!(
      {
        toolName: "read",
        isError: false,
        content: [{ type: "text", text: `export const value${i}=1` }],
      },
      progress,
    );
  }
  let stopped = false;
  const stalled = {
    abort() {
      stopped = true;
    },
  };
  for (let i = 0; i < 40 && !stopped; i++) {
    await h.get("tool_result")!(
      { toolName: "bash", isError: true, content: [{ type: "text", text: "same failure" }] },
      stalled,
    );
    await h.get("tool_call")!({ toolName: "bash", input: { command: `retry-${i}` } }, stalled);
  }
  assert.equal(stopped, true);
});

await test("re-reading already seen content is bounded while new reads run long (R10 dither)", async () => {
  const h = await hooks(limitRepeatedLocalTools);
  let aborted = false;
  const context = {
    abort() {
      aborted = true;
    },
    ui: { notify() {} },
  };
  // Genuine research: 200 distinct reads must never be stopped.
  for (let i = 0; i < 200; i++) {
    await h.get("tool_result")!(
      {
        toolName: "read",
        isError: false,
        content: [{ type: "text", text: `export const value${i}=1 // unique module body` }],
      },
      context,
    );
    assert.equal(
      await h.get("tool_call")!({ toolName: "read", input: { path: `m-${i}.ts` } }, context),
      undefined,
    );
  }
  // Dither like the live R10 run: overlapping windows of one already-read
  // region — every result differs from the previous one (no stall) and each
  // command is unique (no identical-call block), but every result is a
  // substring of the content this turn already delivered.
  const base =
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma";
  await h.get("tool_result")!(
    { toolName: "bash", isError: false, content: [{ type: "text", text: base }] },
    context,
  );
  // 25 unique sliding windows: every output lies inside the already-seen base
  // (contained -> counts as re-reading), yet no two results are identical and
  // no command repeats, so neither the stall nor the identical-call guard fires.
  for (let i = 0; i < 25; i++) {
    const windowText = base.slice(i * 2, i * 2 + 44);
    await h.get("tool_result")!(
      { toolName: "bash", isError: false, content: [{ type: "text", text: windowText }] },
      context,
    );
    const allowed = await h.get("tool_call")!(
      { toolName: "bash", input: { command: `Get-Content src/cli.js -Skip ${73 + i} -First 2` } },
      context,
    );
    if (i < 24) assert.equal(allowed, undefined);
  }
  // The 25th re-read armed the stop; the next call terminates the turn.
  const stopped = await h.get("tool_call")!(
    { toolName: "bash", input: { command: "Get-Content src/cli.js -Skip 98 -First 2" } },
    context,
  );
  assert.equal((stopped as { block?: boolean })?.block, true);
  assert.equal((stopped as { terminate?: boolean })?.terminate, true);
  assert.equal(aborted, true);
  // A workspace mutation resets the history on the next turn.
  await h.get("before_agent_start")!({}, context);
  assert.equal(
    await h.get("tool_call")!({ toolName: "bash", input: { command: "fresh" } }, context),
    undefined,
  );
});
