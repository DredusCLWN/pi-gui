import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localToolGuidanceExtension } from "../dist/local-tool-guidance.js";
import { taskReadinessExtension } from "../dist/task-readiness.js";
import { projectNotesExtension } from "../dist/project-notes-extension.js";
import { limitRepeatedLocalTools } from "../dist/local-only.js";
import { isLoopbackModel, shellFailureClass } from "../dist/local-only.js";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";

type Handler = (event: unknown, ctx: unknown) => unknown;
await test("local endpoints reject credentials and remote hosts while allowing IPv4 and IPv6 loopback", () => {
  for (const baseUrl of ["http://user:secret@localhost:1234/v1", "https://example.com/v1"])
    assert.equal(isLoopbackModel({ baseUrl }), false);
  for (const baseUrl of [
    "http://localhost:1234/v1",
    "http://127.0.0.1:8080/v1",
    "http://[::1]:8080/v1",
  ])
    assert.equal(isLoopbackModel({ baseUrl }), true);
});
async function hooksFor(factory: ExtensionFactory) {
  const hooks = new Map<string, Handler>();
  await factory({
    on(name: string, handler: unknown) {
      hooks.set(name, handler as unknown as Handler);
    },
    getAllTools: () =>
      [
        "read",
        "bash",
        "project_pointers",
        "grep",
        "tool_search",
        "transcript_output",
        "task_checklist",
        "project_verify",
        "project_notes",
      ].map((name) => ({ name })),
    registerTool() {},
    registerFlag() {},
    getFlag: () => undefined,
    registerMessageRenderer() {},
    appendEntry() {},
  } as unknown as Parameters<ExtensionFactory>[0]);
  return hooks;
}

await test("readiness and notes extend SDK sections without forcing away path rules", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-prompt-sections-"));
  const event = {
    messageType: "user",
    prompt: "Fix the build",
    systemPromptOptions: { appendSystemPrompt: "Existing rule" },
  };
  const ctx = {
    model: { baseUrl: "http://localhost:1234/v1" },
    sessionManager: { getBranch: () => [] },
  };
  for (const factory of [
    localToolGuidanceExtension,
    taskReadinessExtension,
    projectNotesExtension(root),
  ]) {
    const hooks = await hooksFor(factory);
    assert.equal(await hooks.get("before_agent_start")!(event, ctx), undefined);
  }
  assert.match(event.systemPromptOptions.appendSystemPrompt, /Existing rule/);
  assert.match(event.systemPromptOptions.appendSystemPrompt, /task_checklist/);
  assert.match(event.systemPromptOptions.appendSystemPrompt, /project_notes/);
});

await test("repeat limits reset only after successful file changes or a new request", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  const command = { toolName: "bash", input: { command: "npm test" } };
  for (let i = 0; i < 3; i++) assert.equal(await hooks.get("tool_call")!(command, {}), undefined);
  assert.equal(((await hooks.get("tool_call")!(command, {})) as { block: boolean }).block, true);
  await hooks.get("tool_result")!({ toolName: "write", isError: true }, {});
  assert.equal(((await hooks.get("tool_call")!(command, {})) as { block: boolean }).block, true);
  await hooks.get("tool_result")!({ toolName: "write", isError: false }, {});
  assert.equal(await hooks.get("tool_call")!(command, {}), undefined);
  await hooks.get("before_agent_start")!({}, {});
  assert.equal(await hooks.get("tool_call")!(command, {}), undefined);
});

await test("stash creation and repeated verification intents are capped without blocking pop", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  const call = (command: string) =>
    hooks.get("tool_call")!({ toolName: "bash", input: { command } }, {}) as {
      block?: boolean;
    };
  const push = (suffix = "") =>
    call(`Set-Location D:\\Projects\\PIGUI; git stash push -- apps/desktop/src/App.tsx ${suffix}`);
  assert.equal(push("")?.block, undefined);
  assert.equal(push("| Out-String")?.block, undefined);
  // Popping the existing stash must remain available: blocking it could strand changes.
  assert.equal(call("Set-Location D:\\Projects\\PIGUI; git stash pop")?.block, undefined);
  assert.equal(push("2>&1")?.block, true);

  const verify = (suffix = "") =>
    call(
      `Set-Location D:\\Projects\\PIGUI; pnpm exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/extension-cards.spec.ts ${suffix}`,
    );
  assert.equal(verify("")?.block, undefined);
  assert.equal(verify("--reporter=line")?.block, undefined);
  assert.equal(verify("--workers=1")?.block, undefined);
  assert.equal(verify("--max-failures=1")?.block, true);

  // A successful rebuild is progress and starts a fresh verification budget.
  assert.equal(
    call("cd D:\\Projects\\PIGUI\\packages\\pi-sdk-driver; pnpm build")?.block,
    undefined,
  );
  await hooks.get("tool_result")!(
    {
      toolName: "bash",
      isError: false,
      input: { command: "pnpm build" },
      content: [],
    },
    {},
  );
  assert.equal(verify("after-build")?.block, undefined);

  // A successful edit is real progress and resets both caps.
  await hooks.get("tool_result")!({ toolName: "edit", isError: false }, {});
  assert.equal(verify("after-edit")?.block, undefined);
});

await test("a piped test command is blocked because the pipe hides its exit code", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  const call = (command: string) =>
    hooks.get("tool_call")!({ toolName: "bash", input: { command } }, {}) as {
      block?: boolean;
      reason?: string;
    };
  const piped = call(
    "Set-Location D:\\Projects\\PIGUI; pnpm exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/extension-cards.spec.ts 2>&1 | Select-Object -First 45",
  );
  assert.equal(piped.block, true);
  assert.match(piped.reason ?? "", /hides its exit code/);
  assert.equal(
    call(
      "Set-Location D:\\Projects\\PIGUI; pnpm exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/extension-cards.spec.ts",
    )?.block,
    undefined,
  );
  // Typecheck is not a test runner; its piped output is allowed.
  assert.equal(
    call("Set-Location D:\\Projects\\PIGUI; pnpm typecheck | Select-Object -Last 5")?.block,
    undefined,
  );
});

await test("blocked variants need a decision at three and stop at five", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  const call = (toolCallId: string) =>
    hooks.get("tool_call")!(
      {
        toolName: "bash",
        toolCallId,
        input: {
          command: "pnpm exec playwright test x.spec.ts 2>&1 | Select-Object -First 5",
        },
      },
      { ui: { notify() {} } },
    ) as { block?: boolean; terminate?: boolean };
  const first = call("a");
  assert.equal(first.block, true);
  assert.equal(first.terminate, undefined);
  const second = call("b");
  assert.equal(second.block, true);
  assert.equal(second.terminate, undefined);
  const third = call("c");
  assert.equal(third.block, true);
  assert.equal(third.terminate, undefined);
  const fourth = call("d");
  assert.equal(fourth.terminate, undefined);
  const fifth = call("e");
  assert.equal(fifth.terminate, true);
  // A successful lookup that returns nothing is not progress: it must not reset the
  // consecutive count, or block/success alternation never reaches the decision threshold.
  const fresh = await hooksFor(limitRepeatedLocalTools);
  const blocked = (toolCallId: string) =>
    fresh.get("tool_call")!(
      {
        toolName: "bash",
        toolCallId,
        input: { command: "pnpm exec playwright test x.spec.ts | Select-Object -First 5" },
      },
      { ui: { notify() {} } },
    ) as { block?: boolean; terminate?: boolean };
  assert.equal(blocked("f").block, true);
  assert.equal(blocked("g").block, true);
  await fresh.get("tool_result")!(
    { toolName: "read", toolCallId: "ok", isError: false, content: [] },
    {},
  );
  assert.equal(blocked("h").terminate, undefined);
  assert.equal(blocked("i").terminate, undefined);
  assert.equal(blocked("j").terminate, true);
  // A real source change is progress and resets the count.
  await fresh.get("tool_result")!(
    { toolName: "edit", toolCallId: "edit", isError: false, content: [] },
    {},
  );
  assert.equal(blocked("k").terminate, undefined);
});

await test("shell failure kinds are classified by cause, not by exact message", () => {
  // Text from the 2026-12-05 session: same cause, different command, line and column.
  assert.equal(
    shellFailureClass(
      'Select-String : Не удается найти параметр, соответствующий имени параметра "Recurse". строка:2 знак:38',
      false,
    ),
    "unknown-parameter",
  );
  assert.equal(
    shellFailureClass(
      'ParserError: Отсутствует закрывающая скобка "}" в выражении или операторе. TerminatorExpectedAtEndOfString',
      false,
    ),
    "parse",
  );
  assert.equal(
    shellFailureClass('Не удается найти путь "C:\\Users\\Idel\\.pi\\agent\\sessions\\x".', false),
    "missing-path",
  );
  assert.equal(
    shellFailureClass(
      "Строка \\ не является допустимым регулярным выражением: Недопустимая обратная косая черта.",
      false,
    ),
    "regex",
  );
  assert.equal(shellFailureClass("cp866: зашифрованный текст", false), "distinct");
  assert.equal(shellFailureClass("sandbox is unavailable", true), "infrastructure");
});

await test("three shell failures of one kind block the tool even when the text differs", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  for (const line of ["строка:2 знак:38", "строка:3 знак:70", "строка:1 знак:9"])
    await hooks.get("tool_result")!(
      {
        toolName: "bash",
        isError: true,
        content: [
          {
            type: "text",
            text: `Select-String : Не удается найти параметр, соответствующий имени параметра "Recurse". ${line}`,
          },
        ],
      },
      {},
    );
  const blocked = await hooks.get("tool_call")!({ toolName: "bash", input: { command: "x" } }, {});
  assert.equal((blocked as { block: boolean }).block, true);
});

await test("unrelated shell failures do not block the tool", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  for (const text of [
    'generic failure one: Не удается найти параметр "Recurse".',
    'generic failure two: Не удается найти путь "C:\\missing".',
    "generic failure three: строка \\ не является допустимым регулярным выражением.",
  ])
    await hooks.get("tool_result")!(
      { toolName: "bash", isError: true, content: [{ type: "text", text }] },
      {},
    );
  const allowed = await hooks.get("tool_call")!({ toolName: "bash", input: { command: "y" } }, {});
  assert.equal(allowed, undefined);
});

await test("unknown shell effects do not erase already-read content", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  const lines = Array.from(
    { length: 28 },
    (_, i) => `source line ${i}: ${"known content ".repeat(4)}`,
  );
  for (const text of [lines.join("\n"), ...lines])
    await hooks.get("tool_result")!(
      {
        toolName: "bash",
        isError: false,
        details: { piGuiWorkspace: { changed: true } },
        content: [{ type: "text", text }],
      },
      {},
    );
  const result = await hooks.get("tool_call")!(
    { toolName: "bash", input: { command: "another read" } },
    {},
  );
  assert.equal((result as { block?: boolean } | undefined)?.block, true);
});

await test("varying tool arguments cannot hide repeated results without progress", async () => {
  const hooks = await hooksFor(limitRepeatedLocalTools);
  let blocked = false;
  for (let i = 0; i < 150; i++) {
    const result = await hooks.get("tool_call")!(
      { toolName: "read", input: { path: `file-${i}.ts` } },
      {},
    );
    if ((result as { block?: boolean } | undefined)?.block) {
      blocked = true;
      break;
    }
    await hooks.get("tool_result")!({ toolName: "write", isError: false }, {});
  }
  assert.equal(blocked, true);
  await hooks.get("before_agent_start")!({}, {});
  assert.equal(
    await hooks.get("tool_call")!({ toolName: "read", input: { path: "fresh.ts" } }, {}),
    undefined,
  );
});
