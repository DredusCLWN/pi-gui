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

type Handler = (event: unknown, ctx: unknown) => Promise<void> | void;

function register(root: string, now: () => number) {
  return (async () => {
    let tool: Tool | undefined;
    const handlers = new Map<string, Handler[]>();
    await procedureNotesExtension(
      root,
      now,
    )({
      registerTool(value: Tool) {
        tool = value;
      },
      on(name: string, handler: Handler) {
        const list = handlers.get(name) ?? [];
        list.push(handler);
        handlers.set(name, list);
      },
    } as never);
    assert.ok(tool);
    return {
      tool,
      handlers,
      now,
    };
  })();
}

await test("procedures are recorded only on explicit request and replayed explicitly", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-proc-ext-"));
  const at = Date.parse("2027-01-02T00:00:00.000Z");
  const { tool } = await register(root, () => at);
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

await test("a request closed by a passing verification compiles one procedure automatically", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-proc-auto-"));
  const at = Date.parse("2027-01-02T00:00:00.000Z");
  const { tool, handlers } = await register(root, () => at);
  const saved: string[] = [];
  const emit = async (branch: unknown[]) => {
    for (const handler of handlers.get("agent_end") ?? []) {
      await handler({}, { sessionManager: { getBranch: () => branch, getSessionId: () => "s-1" } });
    }
  };
  const branch = [
    {
      type: "message",
      message: {
        role: "user",
        content: [{ type: "text", text: "Fix the cart discount and make tests pass" }],
      },
    },
    {
      type: "message",
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "call_1",
            name: "project_verify",
            arguments: { check: "test" },
          },
        ],
      },
    },
    {
      type: "message",
      timestamp: new Date(at).toISOString(),
      message: {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "project_verify",
        isError: false,
        details: {
          verification: { success: true, check: "test", command: "pnpm test", exitCode: 0 },
        },
        content: [{ type: "text", text: "passed" }],
      },
    },
  ];
  try {
    const before = await tool.execute("a0", { action: "list" });
    assert.match(before.content[0]?.text ?? "", /No stored procedures/);

    await emit(branch);
    const listed = await tool.execute("a1", { action: "list" });
    const text = listed.content[0]?.text ?? "";
    assert.match(text, /Verified checks \(/);
    assert.match(text, /project_verify test/);

    // A second identical verification recounts the same procedure instead of duplicating it.
    await emit(branch);
    const again = await tool.execute("a2", { action: "list" });
    const lines = (again.content[0]?.text ?? "")
      .split("\n")
      .filter((line) => /Verified checks/.test(line));
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /confidence=100%/);

    // The select requires the exact intent and stays explicit even for auto-compiled procedures.
    const selected = await tool.execute("a3", {
      action: "select",
      intent: (text.match(/Verified checks \([^)]*\)/) ?? [""])[0],
      explicit: true,
    });
    assert.equal(selected.details?.matched, true);
    assert.match(selected.content[0]?.text ?? "", /project_verify test/);
    void saved;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
