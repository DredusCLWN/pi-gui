import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { procedureNotesExtension } from "../dist/procedure-extension.js";

interface Tool {
  execute: (
    id: string,
    input: Record<string, unknown>,
    signal?: never,
    update?: never,
    ctx?: never,
  ) => Promise<{ content: Array<{ text?: string }>; details?: Record<string, unknown> }>;
}

function register(root: string, now: () => number): Tool {
  let tool: Tool | undefined;
  procedureNotesExtension(
    root,
    now,
  )({
    registerTool(value: Tool) {
      tool = value;
    },
  } as never);
  assert.ok(tool);
  return tool;
}

test("procedures are recorded only on explicit request and replayed explicitly", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-proc-ext-"));
  const at = Date.parse("2027-01-02T00:00:00.000Z");
  const tool = register(root, () => at);
  try {
    const empty = await tool.execute("t0", { action: "list" });
    assert.match(empty.content[0]?.text ?? "", /No stored procedures/);

    const recorded = await tool.execute("t1", {
      action: "record",
      intent: "Run cart tests",
      commands: ["pnpm test"],
      succeeded: true,
    });
    assert.match(recorded.content[0]?.text ?? "", /Recorded procedure proc-/);

    const listed = await tool.execute("t2", { action: "list" });
    assert.match(listed.content[0]?.text ?? "", /Run cart tests/);
    assert.match(listed.content[0]?.text ?? "", /confidence=100%/);

    await assert.rejects(
      () => tool.execute("t3", { action: "select", intent: "Run cart tests" }),
      /explicit only/,
    );
    const selected = await tool.execute("t4", {
      action: "select",
      intent: "Run cart tests",
      explicit: true,
    });
    assert.match(selected.content[0]?.text ?? "", /pnpm test/);
    assert.equal(selected.details?.matched, true);

    const miss = await tool.execute("t5", {
      action: "select",
      intent: "Deploy the website",
      explicit: true,
    });
    assert.equal(miss.details?.fallback, true);

    await tool.execute("t6", {
      action: "record",
      intent: "Run cart tests",
      succeeded: false,
    });
    const afterFailure = await tool.execute("t7", {
      action: "select",
      intent: "Run cart tests",
      explicit: true,
    });
    assert.equal(afterFailure.details?.matched, true, "one failure is not a drop");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
