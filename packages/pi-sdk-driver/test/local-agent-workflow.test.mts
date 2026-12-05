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
