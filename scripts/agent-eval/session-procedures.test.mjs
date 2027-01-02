import assert from "node:assert/strict";
import test from "node:test";
import { countProcedureOutcomes } from "./session-procedures.mjs";

const call = (id, extra = {}) => ({
  type: "message",
  message: {
    role: "assistant",
    content: [
      {
        type: "toolCall",
        id,
        name: "procedure_notes",
        arguments: { action: "select", intent: "Run cart tests", explicit: true, ...extra },
      },
    ],
  },
});
const result = (id, text, isError = false) => ({
  type: "message",
  message: {
    role: "toolResult",
    toolCallId: id,
    toolName: "procedure_notes",
    isError,
    content: [{ type: "text", text }],
  },
});

test("procedure outcomes count matched selects and fallbacks separately", () => {
  const lines = [
    JSON.stringify(call("c1")),
    JSON.stringify(
      result("c1", "Procedure proc-1 (Run cart tests) selected. Run these commands ..."),
    ),
    JSON.stringify(call("c2")),
    JSON.stringify(
      result(
        "c2",
        'No fresh high-confidence procedure matches "Deploy". Fall back to the ordinary agent; nothing was replayed.',
      ),
    ),
    JSON.stringify(call("c3", { action: "list" })),
    JSON.stringify(result("c3", "No stored procedures")),
    JSON.stringify({
      type: "message",
      message: { role: "toolResult", toolCallId: "c1", content: [] },
    }),
  ];
  assert.deepEqual(countProcedureOutcomes(lines), { hits: 1, fallbacks: 1 });
});

test("malformed lines and unrelated tools are ignored", () => {
  const lines = [
    "not json",
    JSON.stringify({
      type: "message",
      message: {
        role: "toolResult",
        toolCallId: "x",
        toolName: "read",
        content: [{ type: "text", text: "Fall back to the ordinary agent" }],
      },
    }),
    JSON.stringify(call("c9")),
  ];
  assert.deepEqual(countProcedureOutcomes(lines), { hits: 0, fallbacks: 0 });
});
