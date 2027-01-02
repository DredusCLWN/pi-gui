import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileProcedure } from "../dist/harness-procedures.js";
import {
  noteToProcedure,
  procedureToNote,
  readProcedures,
  saveProcedure,
} from "../dist/procedure-notes.js";
import { ProjectNoteStore } from "../dist/project-notes.js";

await test("procedure maps onto a project note and back", () => {
  const record = compileProcedure({
    intent: "Fix cart discount",
    commands: ["pnpm test", "pnpm typecheck"],
    tags: ["cart"],
    checkedAt: "2027-01-01T00:00:00.000Z",
  });
  const note = procedureToNote(record);
  assert.ok(note.tags.includes("procedure"));
  assert.ok(note.text.length <= 600);
  const back = noteToProcedure(note);
  assert.equal(back?.intent, "Fix cart discount");
  assert.deepEqual(back?.commands, ["pnpm test", "pnpm typecheck"]);
  assert.equal(back?.succeeded, 1);
  assert.equal(back?.failed, 0);
  assert.equal(back?.intentKey, record.intentKey);
  assert.equal(noteToProcedure({ ...note, tags: ["lesson"] }), undefined);
});

await test("procedures round-trip through the existing project-notes store", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-procedure-notes-"));
  const store = new ProjectNoteStore(root);
  const record = compileProcedure({
    intent: "Fix cart discount",
    commands: ["pnpm test"],
    checkedAt: "2027-01-01T00:00:00.000Z",
  });
  await saveProcedure(store, record);
  const loaded = await readProcedures(store);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]?.id, record.id);
  assert.deepEqual(loaded[0]?.commands, ["pnpm test"]);
  // A second save replaces the record, not duplicates it.
  await saveProcedure(store, { ...record, succeeded: 3 });
  const again = await readProcedures(store);
  assert.equal(again.length, 1);
  assert.equal(again[0]?.succeeded, 3);
});
