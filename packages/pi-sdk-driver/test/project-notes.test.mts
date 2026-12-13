import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProjectNoteStore, selectProjectNotes, renderProjectNote } from "../dist/project-notes.js";

const note = (id: string, text: string) => ({
  id,
  text,
  tags: ["build"],
  checkedAt: "2026-11-27T00:00:00.000Z",
  source: { kind: "tool" as const, id: "check", toolName: "bash", excerpt: "build passed" },
});

await test("project notes survive reopen and concurrent writers preserve both records", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-notes-"));
  await Promise.all([
    new ProjectNoteStore(root).put(note("a", "Build using npm run build")),
    new ProjectNoteStore(root).put(note("b", "Run the exporter check")),
  ]);
  const saved = await new ProjectNoteStore(root).read();
  assert.deepEqual(saved.map((item) => item.id).sort(), ["a", "b"]);
  assert.equal(saved[0]?.source.id, "check");
  const path = join(root, ".pi", "project-notes.json");
  await writeFile(path, '{"version":99,"notes":[]}');
  await assert.rejects(
    () => new ProjectNoteStore(root).put(note("c", "Keep data")),
    /Invalid project notes/,
  );
  assert.equal(await readFile(path, "utf8"), '{"version":99,"notes":[]}');
});

await test("only relevant whole notes fit the automatic loading budget", () => {
  const notes = [
    note("build", "Run npm run build"),
    { ...note("audio", "Audio uses WAV"), tags: ["audio"] },
    note("large", "Build " + "x".repeat(590)),
  ];
  const selected = selectProjectNotes(notes, "build", 128);
  assert.ok(selected.some((item) => item.id === "build"));
  assert.ok(selected.every((item) => item.id !== "audio"));
  assert.ok(Buffer.byteLength(selected.map(renderProjectNote).join("\n"), "utf8") <= 128 * 3);
  assert.equal(
    selected.some((item) => item.id === "large"),
    false,
  );
});

await test("automatic notes stop trusting tool facts after workspace files change", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-note-freshness-"));
  await writeFile(join(root, "source.ts"), "export const value = 1;");
  const store = new ProjectNoteStore(root);
  await store.put(note("value", "The exported value is 1"));
  assert.equal((await store.readCurrent()).length, 1);
  await writeFile(join(root, "source.ts"), "export const value = 200;");
  assert.equal((await store.readCurrent()).length, 0);
  assert.equal((await store.read()).length, 1);
  await store.put({
    ...note("decision", "Keep the public API"),
    source: { kind: "user", id: "request", excerpt: "Keep the public API" },
  });
  await writeFile(join(root, "untracked.ts"), "new source file");
  assert.deepEqual(
    (await store.readCurrent()).map((row) => row.id),
    ["decision"],
  );
});

await test("saving a fact cannot re-label evidence from before a later edit as current", async () => {
  const { projectNotesExtension } = await import("../dist/project-notes-extension.js");
  const root = await mkdtemp(join(tmpdir(), "pi-note-evidence-"));
  let tool: import("@earendil-works/pi-coding-agent").ToolDefinition | undefined;
  await projectNotesExtension(root)({
    on() {},
    registerTool(value: typeof tool) {
      tool = value;
    },
  } as never);
  const branch = [
    {
      id: "old",
      type: "message",
      timestamp: "2026-11-27T00:00:00Z",
      message: {
        role: "toolResult",
        toolCallId: "old-check",
        toolName: "bash",
        isError: false,
        content: [{ type: "text", text: "passed" }],
      },
    },
    {
      type: "message",
      message: { role: "toolResult", toolCallId: "edit", toolName: "edit", isError: false },
    },
  ];
  await assert.rejects(
    () =>
      tool!.execute(
        "save",
        { action: "save", id: "old", text: "Build passes", evidence: "old-check" },
        undefined,
        undefined,
        { sessionManager: { getBranch: () => branch } } as never,
      ),
    /changed|stale|after/i,
  );
});

await test("a note can be forgotten and an unknown id stays a harmless no-op", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-notes-remove-"));
  const store = new ProjectNoteStore(root);
  await store.put(note("build", "Build using npm run build"));
  await store.put(note("audio", "Audio uses WAV"));
  await store.remove("build");
  assert.deepEqual(
    (await store.read()).map((item) => item.id),
    ["audio"],
  );
  await store.remove("missing");
  assert.deepEqual(
    (await store.read()).map((item) => item.id),
    ["audio"],
  );
});

await test("a Russian query with a different ending still finds its note", () => {
  const notes = [
    note("sidebar", "Порядок проектов в сайдбар хранится в projectOrder"),
    note("audio", "Audio uses WAV"),
  ];
  // "сайдбаре" (prepositional) is not a substring of "сайдбар"; the shared stem must match.
  const selected = selectProjectNotes(notes, "починить порядок в сайдбаре", 512);
  assert.deepEqual(
    selected.map((item) => item.id),
    ["sidebar"],
  );
});

await test("freshness kinds: none survives edits, paths follows only its files", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-notes-scope-"));
  await writeFile(join(root, "verify.mjs"), "one\n");
  await writeFile(join(root, "other.mjs"), "one\n");
  const store = new ProjectNoteStore(root);
  await store.put({
    ...note("command", "node verify.mjs works"),
    source: { ...note("command", "").source, fingerprintKind: "none" },
  });
  await store.put({
    ...note("scoped", "ALLOW=1 node verify.mjs works"),
    source: { ...note("scoped", "").source, fingerprintKind: "paths", paths: ["verify.mjs"] },
  });

  await writeFile(join(root, "other.mjs"), "two two\n");
  assert.deepEqual((await store.readCurrent()).map((item) => item.id).sort(), [
    "command",
    "scoped",
  ]);

  await writeFile(join(root, "verify.mjs"), "two two\n");
  assert.deepEqual(
    (await store.readCurrent()).map((item) => item.id),
    ["command"],
  );
});

await test("usage counts injections and runs that reused the working command", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-notes-usage-"));
  const store = new ProjectNoteStore(root);
  await store.put({
    ...note("lesson", "node verify.mjs works"),
    source: {
      ...note("lesson", "").source,
      fingerprintKind: "none",
      workingCommand: "node verify.mjs",
    },
  });
  await store.recordUsage(["lesson"], [], "2026-12-13T10:00:00.000Z");
  await store.recordUsage(["lesson"], ["lesson"], "2026-12-13T11:00:00.000Z");
  const saved = (await store.read()).find((item) => item.id === "lesson")!;
  assert.deepEqual(saved.usage, {
    applied: 2,
    helped: 1,
    lastAppliedAt: "2026-12-13T11:00:00.000Z",
  });
});

await test("paraphrase coverage is measured, not assumed", () => {
  const lesson = {
    ...note(
      "lesson-paraphrase",
      '"node verify.mjs" failed (guard: set ALLOW=1); "ALLOW=1 node verify.mjs" worked',
    ),
    source: {
      ...note("lesson-paraphrase", "").source,
      fingerprintKind: "none" as const,
      workingCommand: "ALLOW=1 node verify.mjs",
    },
  };
  const prompts = [
    "почему падает проверка?",
    "как запустить verify",
    "команда проверки не проходит",
    "что делать с verify.mjs",
    "скрипт проверки выдаёт ошибку",
    "как прогнать проверки проекта",
    "verify не работает",
    "нужен ли ALLOW",
    "как обойти guard",
    "запусти проверку и почини",
    "что мы знаем про verify.mjs",
    "ошибка checks failed",
    "проверь проект и почини",
    "как проходят тесты",
    "сломался ci",
  ];
  const hits = prompts.filter((prompt) => selectProjectNotes([lesson], prompt, 512).length > 0);
  // Bilingual clusters bridge "проверка"/"тесты"/"ci" to the English command name.
  assert.equal(hits.length, prompts.length, `only ${hits.length}/15 phrasings reached the lesson`);
  for (const prompt of prompts)
    assert.equal(selectProjectNotes([lesson], prompt, 512).length, 1, prompt);

  // Unrelated prompts must not pull the lesson in.
  for (const prompt of ["настрой шрифт", "как дела", "покажи погоду", "смени тему"])
    assert.equal(selectProjectNotes([lesson], prompt, 512).length, 0, prompt);

  // A note about another topic is not selected just because the query mentions checks.
  const audio = {
    ...note("audio", "Audio uses WAV and 48 kHz"),
    source: { ...note("audio", "").source, fingerprintKind: "none" as const },
  };
  assert.equal(selectProjectNotes([audio], "проверь проект и почини", 512).length, 0);
});
