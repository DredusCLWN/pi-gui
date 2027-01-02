import assert from "node:assert/strict";
import test from "node:test";
import { protectCompactionSummary } from "../dist/local-compaction-state.js";

await test("compaction lists addressable originals by id without copying bodies", () => {
  const branch = [
    {
      type: "message",
      id: "user-1",
      message: { role: "user", content: "Continue the exporter fix." },
    },
    {
      type: "message",
      id: "assistant-1",
      message: {
        role: "assistant",
        content: [
          { type: "toolCall", id: "call_1", name: "read", arguments: { path: "src/a.ts" } },
        ],
      },
    },
    {
      type: "message",
      id: "result-1",
      message: {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "read",
        isError: false,
        content: [{ type: "text", text: "x".repeat(400) }],
      },
    },
    { type: "compaction", summary: "Working" },
  ];
  const summary = protectCompactionSummary("Working", branch, 32768);
  assert.match(summary, /Addressable originals/);
  assert.match(summary, /entry=user-1/);
  assert.match(summary, /entry=assistant-1/);
  assert.match(summary, /toolResult=call_1/);
  assert.ok(!summary.includes("x".repeat(200)), "anchor list must not copy tool output bodies");
  assert.equal(protectCompactionSummary(summary, branch, 32768), summary);
});
