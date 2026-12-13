import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { extractRecipeFacts } from "../dist/recipe-facts.js";

type Entry = Record<string, unknown>;

const user = (text: string): Entry => ({
  type: "message",
  id: "user-1",
  timestamp: "2026-12-13T10:00:00.000Z",
  message: { role: "user", content: [{ type: "text", text }] },
});

const verifyCall = (id: string, check: string): Entry => ({
  type: "message",
  id: `call-${id}`,
  message: {
    role: "assistant",
    content: [{ type: "toolCall", id, name: "project_verify", arguments: { check } }],
  },
});

const verifyResult = (id: string, isError = false): Entry => ({
  type: "message",
  id: `result-${id}`,
  timestamp: "2026-12-13T10:01:00.000Z",
  message: {
    role: "toolResult",
    toolName: "project_verify",
    toolCallId: id,
    isError,
    content: [{ type: "text", text: isError ? "failed" : "passed" }],
  },
});

const finalReply = (stopReason = "stop"): Entry => ({
  type: "message",
  id: "reply",
  timestamp: "2026-12-13T10:02:00.000Z",
  message: {
    role: "assistant",
    stopReason,
    content: [{ type: "text", text: "Готово." }],
  },
});

await test("a completed request closed by a verification becomes one recipe", () => {
  const branch = [
    user("Почини кнопку в карточке проверки"),
    verifyCall("v1", "typecheck"),
    verifyResult("v1"),
    finalReply(),
  ];
  const recipes = extractRecipeFacts(branch);
  assert.equal(recipes.length, 1);
  const recipe = recipes[0]!;
  assert.match(recipe.id, /^recipe-[a-z0-9]{6,16}$/);
  assert.match(recipe.text, /Почини кнопку/);
  assert.match(recipe.text, /project_verify typecheck/);
  assert.deepEqual([...recipe.tags].sort(), ["recipe", "verification"]);
  assert.equal(recipe.evidenceCallId, "v1");
});

await test("a run that ended in an error teaches no recipe", () => {
  const branch = [
    user("Почини кнопку"),
    verifyCall("v1", "typecheck"),
    verifyResult("v1"),
    finalReply("error"),
  ];
  assert.deepEqual(extractRecipeFacts(branch), []);
});

await test("a shell check counts, a plain listing does not", () => {
  const shellCall = (id: string, command: string): Entry => ({
    type: "message",
    message: {
      role: "assistant",
      content: [{ type: "toolCall", id, name: "bash", arguments: { command } }],
    },
  });
  const shellResult = (id: string): Entry => ({
    type: "message",
    timestamp: "2026-12-13T10:01:00.000Z",
    message: { role: "toolResult", toolName: "bash", toolCallId: id, isError: false, content: [] },
  });
  const withCheck = extractRecipeFacts([
    user("Прогони проверки"),
    shellCall("b1", "pnpm --filter @pi-gui/desktop typecheck"),
    shellResult("b1"),
    finalReply(),
  ]);
  assert.equal(withCheck.length, 1);
  assert.match(withCheck[0]!.text, /typecheck/);

  const listing = extractRecipeFacts([
    user("Посмотри файлы"),
    shellCall("b2", "ls -la"),
    shellResult("b2"),
    finalReply(),
  ]);
  assert.deepEqual(listing, []);
});

await test("a prompt carrying a credential is not copied into a recipe", () => {
  const branch = [
    user("Запусти с Authorization: Bearer sk-live-abcdefghijklmnop"),
    verifyCall("v1", "typecheck"),
    verifyResult("v1"),
    finalReply(),
  ];
  assert.deepEqual(extractRecipeFacts(branch), []);
});

await test("the same verification sequence maps to one recipe id", () => {
  const first = extractRecipeFacts([
    user("Первая задача"),
    verifyCall("v1", "typecheck"),
    verifyResult("v1"),
    finalReply(),
  ])[0];
  const second = extractRecipeFacts([
    user("Другая задача"),
    verifyCall("v9", "typecheck"),
    verifyResult("v9"),
    finalReply(),
  ])[0];
  assert.equal(first?.id, second?.id);
});

await test("the extension saves one recipe and keeps at most eight", async () => {
  const { recipeFactsExtension } = await import("../dist/recipe-facts.js");
  const { ProjectNoteStore } = await import("../dist/project-notes.js");
  const root = await mkdtemp(join(tmpdir(), "pi-recipes-"));
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  await recipeFactsExtension(root)({
    on(name: string, handler: (event: unknown, ctx: unknown) => unknown) {
      handlers.set(name, handler);
    },
  } as never);
  const ctxFor = (check: string) => ({
    model: { baseUrl: "http://127.0.0.1:1234/v1" },
    sessionManager: {
      getBranch: () => [
        user(`Задача ${check}`),
        verifyCall("v1", check),
        verifyResult("v1"),
        finalReply(),
      ],
    },
    ui: { notify() {} },
  });
  await handlers.get("agent_end")!({ messages: [] }, ctxFor("build"));
  const saved = await new ProjectNoteStore(root).read();
  assert.equal(saved.length, 1);
  assert.match(saved[0]!.text, /project_verify build/);
  assert.equal(saved[0]!.source.fingerprintKind, "none");
  assert.equal(saved[0]!.source.workspaceFingerprint, undefined);
  const raw = JSON.parse(await readFile(join(root, ".pi", "project-notes.json"), "utf8")) as {
    notes: { id: string }[];
  };
  assert.equal(raw.notes.length, 1);

  // Nine distinct recipes leave eight: the oldest one is evicted, not the newest.
  for (let index = 0; index < 9; index += 1)
    await handlers.get("agent_end")!({ messages: [] }, ctxFor(`check-${index}`));
  const after = await new ProjectNoteStore(root).read();
  assert.equal(after.length, 8);
  assert.ok(after.some((note) => note.text.includes("check-8")));
});
