import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { extractLessonFacts } from "../dist/lesson-facts.js";

type Entry = Record<string, unknown>;

const call = (id: string, command: string, tool = "bash"): Entry => ({
  type: "message",
  id: `call-${id}`,
  message: {
    role: "assistant",
    content: [{ type: "toolCall", id, name: tool, arguments: { command } }],
  },
});

const result = (id: string, text: string, isError: boolean, tool = "bash"): Entry => ({
  type: "message",
  id: `result-${id}`,
  message: {
    role: "toolResult",
    toolName: tool,
    toolCallId: id,
    isError,
    content: [{ type: "text", text }],
  },
});

await test("a failed command followed by a working variant becomes one lesson", () => {
  const branch = [
    call("a", "npm run build"),
    result("a", "npm : The term 'npm' is not recognized", true),
    call("b", 'cmd /c "npm run build"'),
    result("b", "build passed", false),
  ];
  const lessons = extractLessonFacts(branch);
  assert.equal(lessons.length, 1);
  const lesson = lessons[0]!;
  assert.match(lesson.id, /^lesson-[a-z0-9]{6,16}$/);
  assert.match(lesson.text, /npm run build/);
  assert.match(lesson.text, /cmd \/c/);
  assert.equal(lesson.evidenceCallId, "b");
  assert.deepEqual([...lesson.tags].sort(), ["bash", "lesson"]);
});

await test("a failure with no working variant teaches nothing", () => {
  const branch = [call("a", "npm run build"), result("a", "boom", true)];
  assert.deepEqual(extractLessonFacts(branch), []);
});

await test("an identical retry is not a lesson", () => {
  const branch = [
    call("a", "npm run build"),
    result("a", "boom", true),
    call("b", "npm run build"),
    result("b", "boom again", false),
  ];
  assert.deepEqual(extractLessonFacts(branch), []);
});

await test("an unrelated later command is not a lesson", () => {
  const branch = [
    call("a", "npm run build"),
    result("a", "boom", true),
    call("b", "git status"),
    result("b", "clean", false),
  ];
  assert.deepEqual(extractLessonFacts(branch), []);
});

await test("commands carrying credentials never become lessons", () => {
  const branch = [
    call("a", 'curl -H "Authorization: Bearer sk-live-abcdefghijklmnop" https://example.test'),
    result("a", "401", true),
    call("b", 'curl -H "Authorization: Bearer glue-abcdefghijklmnop" https://example.test'),
    result("b", "200", false),
  ];
  assert.deepEqual(extractLessonFacts(branch), []);
});

await test("a lesson is only produced after the success, and the same pair stays one lesson", () => {
  const branch = [
    call("a", "npm run build"),
    result("a", "boom", true),
    call("b", 'cmd /c "npm run build"'),
    result("b", "ok", false),
    call("c", "npm run build"),
    result("c", "boom", true),
    call("d", 'cmd /c "npm run build"'),
    result("d", "ok", false),
  ];
  const lessons = extractLessonFacts(branch);
  assert.equal(lessons.length, 1);
  assert.equal(lessons[0]?.evidenceCallId, "b");
});

await test("the extension saves a lesson as a project note and drops it when source changes", async () => {
  const { lessonFactsExtension } = await import("../dist/lesson-facts.js");
  const { ProjectNoteStore } = await import("../dist/project-notes.js");
  const root = await mkdtemp(join(tmpdir(), "pi-lessons-"));
  await writeFile(join(root, "source.ts"), "export const value = 1;");
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await lessonFactsExtension(root)({
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      handlers.set(name, handler);
    },
  } as never);
  const branch = [
    {
      type: "message",
      timestamp: "2026-12-13T10:00:00.000Z",
      message: { role: "user", content: [] },
    },
    call("a", "npm run build"),
    result("a", "npm : not recognized", true),
    call("b", 'cmd /c "npm run build"'),
    result("b", "build passed", false),
  ];
  const ctx = {
    model: { baseUrl: "http://127.0.0.1:47831/v1" },
    sessionManager: { getBranch: () => branch },
    ui: { notify() {} },
  };
  await handlers.get("agent_end")!({ messages: [] }, ctx);
  const saved = await new ProjectNoteStore(root).read();
  assert.equal(saved.length, 1);
  assert.match(saved[0]!.text, /cmd \/c/);
  assert.equal(saved[0]!.source.kind, "tool");
  assert.equal(saved[0]!.source.id, "b");
  assert.equal(saved[0]!.source.toolName, "bash");
  assert.ok(saved[0]!.source.workspaceFingerprint);

  // A remote endpoint is not the machine this lesson describes.
  const remoteRoot = await mkdtemp(join(tmpdir(), "pi-lessons-remote-"));
  const remoteHandlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await lessonFactsExtension(remoteRoot)({
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      remoteHandlers.set(name, handler);
    },
  } as never);
  await remoteHandlers.get("agent_end")!(
    { messages: [] },
    { ...ctx, model: { baseUrl: "https://api.example.test/v1" } },
  );
  assert.deepEqual(await new ProjectNoteStore(remoteRoot).read(), []);

  // Source changes invalidate the automatic loading, exactly like a hand-saved tool note.
  await writeFile(join(root, "source.ts"), "export const value = 2;");
  assert.deepEqual(await new ProjectNoteStore(root).readCurrent(), []);
  assert.equal((await new ProjectNoteStore(root).read()).length, 1);
});

await test("learning can be switched off without touching saved notes", async () => {
  const { lessonFactsExtension } = await import("../dist/lesson-facts.js");
  const { ProjectNoteStore } = await import("../dist/project-notes.js");
  const root = await mkdtemp(join(tmpdir(), "pi-lessons-off-"));
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await lessonFactsExtension(root)({
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      handlers.set(name, handler);
    },
  } as never);
  const branch = [
    call("a", "npm run build"),
    result("a", "npm : not recognized", true),
    call("b", 'cmd /c "npm run build"'),
    result("b", "build passed", false),
  ];
  const previous = process.env.PI_GUI_LESSON_FACTS;
  process.env.PI_GUI_LESSON_FACTS = "0";
  try {
    await handlers.get("agent_end")!(
      { messages: [] },
      {
        model: { baseUrl: "http://127.0.0.1:1234/v1" },
        sessionManager: { getBranch: () => branch },
        ui: { notify() {} },
      },
    );
  } finally {
    if (previous === undefined) delete process.env.PI_GUI_LESSON_FACTS;
    else process.env.PI_GUI_LESSON_FACTS = previous;
  }
  assert.deepEqual(await new ProjectNoteStore(root).read(), []);
});

await test("the settings switch disables learning without a restart", async () => {
  const { lessonFactsExtension } = await import("../dist/lesson-facts.js");
  const { ProjectNoteStore } = await import("../dist/project-notes.js");
  const root = await mkdtemp(join(tmpdir(), "pi-lessons-toggle-"));
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  let enabled = false;
  await lessonFactsExtension(
    root,
    () => enabled,
  )({
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      handlers.set(name, handler);
    },
  } as never);
  const branch = [
    call("a", "npm run build"),
    result("a", "npm : not recognized", true),
    call("b", 'cmd /c "npm run build"'),
    result("b", "build passed", false),
  ];
  const ctx = {
    model: { baseUrl: "http://127.0.0.1:1234/v1" },
    sessionManager: { getBranch: () => branch },
    ui: { notify() {} },
  };
  await handlers.get("agent_end")!({ messages: [] }, ctx);
  assert.deepEqual(await new ProjectNoteStore(root).read(), []);
  enabled = true;
  await handlers.get("agent_end")!({ messages: [] }, ctx);
  assert.equal((await new ProjectNoteStore(root).read()).length, 1);
});
