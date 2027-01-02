/**
 * Bridges deterministic procedures to the existing project-notes store.
 * Procedures are persisted as ordinary notes tagged "procedure" (no second
 * storage, no separate history file): the existing atomic write, lease and
 * workspace-fingerprint rules apply unchanged.
 */
import type { ProjectNote, ProjectNoteStore } from "./project-notes.js";
import {
  procedureIntentKey,
  resolveProcedures,
  type ProcedureRecord,
} from "./harness-procedures.js";

const PROCEDURE_TAG = "procedure";
const SUFFIX = /(?:^|\s)\[succeeded=(\d+);failed=(\d+)\]$/;

/** Deterministic projection of a procedure onto a project note. */
export function procedureToNote(record: ProcedureRecord): ProjectNote {
  const baseText = `Procedure: ${record.intent}`;
  const suffix = ` [succeeded=${record.succeeded};failed=${record.failed}]`;
  const text = `${baseText.slice(0, 600 - suffix.length)}${suffix}`;
  const tags = [...new Set([PROCEDURE_TAG, ...record.tags])].slice(0, 6);
  return {
    id: record.id,
    text,
    tags,
    checkedAt: record.checkedAt,
    source: {
      kind: "tool",
      id: record.id,
      toolName: "procedure",
      excerpt: record.commands.join("\n").slice(0, 300),
      fingerprintKind: "none",
      workingCommands: record.commands.map((command) => command.slice(0, 300)),
      intentKey: record.intentKey,
    },
    usage: {
      applied: record.succeeded,
      helped: record.succeeded,
      ...(record.lastUsedAt !== undefined ? { lastAppliedAt: record.lastUsedAt } : {}),
    },
  };
}

/** Reverses procedureToNote; returns undefined for non-procedure notes. */
export function noteToProcedure(note: ProjectNote): ProcedureRecord | undefined {
  if (!note.tags.includes(PROCEDURE_TAG)) return undefined;
  if (note.source.kind !== "tool" || note.source.toolName !== "procedure") return undefined;
  const commands =
    note.source.workingCommands ?? (note.source.workingCommand ? [note.source.workingCommand] : []);
  if (commands.length === 0) return undefined;
  const match = SUFFIX.exec(note.text);
  const body = match ? note.text.slice(0, match.index) : note.text;
  const intent = body.replace(/^Procedure:\s*/, "").trim();
  if (!intent) return undefined;
  const succeeded = match ? Number(match[1]) : (note.usage?.helped ?? 0);
  const failed = match ? Number(match[2]) : 0;
  return {
    id: note.id,
    intent,
    commands: [...commands],
    tags: note.tags.filter((tag) => tag !== PROCEDURE_TAG),
    intentKey: note.source.intentKey ?? procedureIntentKey(intent, commands),
    source: "verified-run",
    checkedAt: note.checkedAt,
    succeeded: Number.isFinite(succeeded) ? succeeded : 0,
    failed: Number.isFinite(failed) ? failed : 0,
    ...(note.usage?.lastAppliedAt !== undefined ? { lastUsedAt: note.usage.lastAppliedAt } : {}),
  };
}

/** Reads all procedures from the existing store, newest per intent key. */
export async function readProcedures(store: ProjectNoteStore): Promise<ProcedureRecord[]> {
  const notes = await store.read();
  const records: ProcedureRecord[] = [];
  for (const note of notes) {
    const record = noteToProcedure(note);
    if (record) records.push(record);
  }
  return resolveProcedures(records);
}

/** Saves one procedure into the existing store and returns the stored record. */
export async function saveProcedure(
  store: ProjectNoteStore,
  record: ProcedureRecord,
  signal?: AbortSignal,
): Promise<ProcedureRecord> {
  await store.put(procedureToNote(record), signal);
  return record;
}
