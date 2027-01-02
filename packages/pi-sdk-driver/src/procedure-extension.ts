import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { repairJsonStringFields } from "./argument-repair.js";
import {
  PROCEDURE_FRESHNESS_MS,
  compileProcedure,
  procedureConfidence,
  procedureIntentKey,
  procedureIsFresh,
  recordProcedureReplay,
  selectProcedure,
  type ProcedureRecord,
} from "./harness-procedures.js";
import { extractRecipeFacts } from "./recipe-facts.js";
import { ProjectNoteStore } from "./project-notes.js";
import { readProcedures, saveProcedure } from "./procedure-notes.js";

/**
 * Runtime surface for deterministic procedures stored as project notes.
 * Procedures never execute commands themselves: `select` returns the recorded
 * commands so the agent runs them explicitly with the normal tools, and
 * `record` stores a confirmed replay. Any mismatch falls back to the agent.
 */
export function procedureNotesExtension(
  root: string,
  now: () => number = Date.now,
  isEnabled: () => boolean = () => true,
  onSaved?: (sessionId: string, note: string) => void,
): ExtensionFactory {
  return (pi) => {
    const store = new ProjectNoteStore(root);
    // Deterministic compilation: a request closed by a real passing verification
    // records its commands as a procedure. No model call, no command is executed
    // here; replay still requires an explicit `select` from the agent.
    pi.on("agent_end", async (_event, ctx) => {
      if (!isEnabled()) return;
      if (process.env.PI_GUI_PROCEDURES === "0") return;
      try {
        const branch = ctx.sessionManager.getBranch();
        const fact = extractRecipeFacts(branch)[0];
        if (!fact) return;
        const sessionId =
          typeof ctx.sessionManager.getSessionId === "function"
            ? ctx.sessionManager.getSessionId()
            : "";
        const spec = `Verified checks (${fact.intentKey.replace(/^recipe:/, "")})`.slice(0, 180);
        const records = await readProcedures(store);
        const existing = records.find((record) => record.intentKey === fact.intentKey);
        const stamp = new Date(now()).toISOString();
        let next: ProcedureRecord;
        if (existing) {
          next = recordProcedureReplay(existing, true, fact.checkedAt);
        } else {
          const compiled = compileProcedure({
            intent: spec,
            commands: fact.commands,
            tags: ["auto"],
            checkedAt: fact.checkedAt,
          });
          next = { ...compiled, intentKey: fact.intentKey };
        }
        void stamp;
        await saveProcedure(store, next);
        onSaved?.(sessionId, next.intent);
      } catch {
        // Learning must never break a run.
      }
    });
    pi.registerTool({
      name: "procedure_notes",
      label: "Procedures",
      exposure: "deferred",
      defaultActive: false,
      description:
        'List, select or record deterministic procedures compiled from confirmed verification runs. action:"select" requires explicit:true and returns commands to run with project_verify or bash; procedures never run commands on their own and fall back to the ordinary agent when nothing fresh matches. action:"record" stores a confirmed replay; action:"list" shows stored procedures with confidence and freshness.',
      prepareArguments: (args) => repairJsonStringFields(args, ["commands", "tags"]) as never,
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "select", "record"] },
          intent: { type: "string", maxLength: 200 },
          commands: {
            type: "array",
            maxItems: 8,
            items: { type: "string", maxLength: 300 },
          },
          tags: { type: "array", maxItems: 6, items: { type: "string", maxLength: 40 } },
          explicit: {
            type: "boolean",
            description: "Must be true to replay: replay is never automatic",
          },
          succeeded: {
            type: "boolean",
            description: "Outcome of an explicit replay, recorded via action:record",
          },
        },
      },
      async execute(_id, input) {
        const params = input as {
          action?: string;
          intent?: string;
          commands?: string[];
          tags?: string[];
          explicit?: boolean;
          succeeded?: boolean;
        };
        const at = now();
        const records = await readProcedures(store);
        if (params.action === "list") {
          if (records.length === 0)
            return {
              content: [
                {
                  type: "text",
                  text: "No stored procedures. They appear only after a confirmed verification run is recorded.",
                },
              ],
              details: { ids: [] as string[] } as Record<string, unknown>,
            };
          const lines = records.map((record) => {
            const confidence = Math.round(procedureConfidence(record) * 100);
            const fresh = procedureIsFresh(record, at) ? "fresh" : "stale";
            return `${record.id} | ${record.intent} | ${record.commands.join("; ")} | confidence=${confidence}% | ${fresh}`;
          });
          return {
            content: [{ type: "text", text: lines.join("\n") }],
            details: { ids: records.map((record) => record.id) } as Record<string, unknown>,
          };
        }
        if (params.action === "select") {
          if (params.explicit !== true)
            throw new Error(
              "Procedure replay is explicit only: pass explicit:true to select a procedure.",
            );
          const intent = typeof params.intent === "string" ? params.intent.trim() : "";
          if (!intent) throw new Error("intent is required for action:select.");
          // Match by intent text over stored records; the intent key also covers the
          // commands, which are unknown before selection.
          const byIntent = records.filter((record) => record.intent === intent);
          const decision = byIntent
            .map((record) =>
              selectProcedure([record], record.intentKey, at, { explicitReplay: true }),
            )
            .find((candidate): candidate is NonNullable<typeof candidate> => !!candidate);
          if (!decision)
            return {
              content: [
                {
                  type: "text",
                  text: `No fresh high-confidence procedure matches "${intent}". Fall back to the ordinary agent; nothing was replayed.`,
                },
              ],
              details: { matched: false, fallback: true } as Record<string, unknown>,
            };
          return {
            content: [
              {
                type: "text",
                text: `Procedure ${decision.record.id} (${decision.record.intent}) selected. Run these commands explicitly with project_verify or bash, then record the outcome with action:"record": ${decision.record.commands.join("; ")}`,
              },
            ],
            details: {
              matched: true,
              id: decision.record.id,
              commands: [...decision.record.commands],
              reason: decision.reason,
            } as Record<string, unknown>,
          };
        }
        if (params.action === "record") {
          const intent = typeof params.intent === "string" ? params.intent.trim() : "";
          if (!intent) throw new Error("intent is required for action:record.");
          const commands = Array.isArray(params.commands)
            ? params.commands.filter((command): command is string => typeof command === "string")
            : [];
          const existing = records.find((record) => record.intent === intent);
          const stamp = new Date(at).toISOString();
          let next: ProcedureRecord;
          if (existing) {
            next = recordProcedureReplay(existing, params.succeeded === true, stamp);
          } else {
            if (commands.length === 0)
              throw new Error("commands are required to record a new procedure.");
            next = compileProcedure({
              intent,
              commands,
              ...(Array.isArray(params.tags) ? { tags: params.tags } : {}),
              checkedAt: stamp,
            });
            next = recordProcedureReplay(next, params.succeeded === true, stamp);
          }
          await saveProcedure(store, next);
          return {
            content: [
              {
                type: "text",
                text: `Recorded procedure ${next.id}: ${next.intent} (succeeded=${next.succeeded}, failed=${next.failed}; fresh for ${Math.round(PROCEDURE_FRESHNESS_MS / 86_400_000)} days after the last confirmed run).`,
              },
            ],
            details: { id: next.id, succeeded: next.succeeded, failed: next.failed } as Record<
              string,
              unknown
            >,
          };
        }
        throw new Error("action must be list, select or record.");
      },
    });
  };
}
