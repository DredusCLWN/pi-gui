import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { taskReadinessExtension } from "../dist/task-readiness.js";

type Handler = (event: unknown, ctx: unknown) => unknown;

async function hooksFor() {
  const hooks = new Map<string, Handler>();
  const pi = {
    on(name: string, handler: Handler) {
      hooks.set(name, handler);
    },
    registerTool() {},
    registerFlag() {},
    getFlag: () => undefined,
    registerMessageRenderer() {},
    appendEntry() {},
  };
  await taskReadinessExtension(pi as never);
  return { hooks };
}

function workspace(scripts: Record<string, string> | undefined) {
  const root = mkdtempSync(join(tmpdir(), "pigui-typecheck-gate-"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "gate", scripts: scripts ?? {} }),
  );
  return root;
}

const user = { id: "user-1", type: "message", message: { role: "user", content: "Fix it" } };
const tsEditCall = {
  type: "message",
  message: {
    role: "assistant",
    content: [{ type: "toolCall", id: "edit-1", name: "edit", arguments: { path: "src/app.ts" } }],
  },
};
const tsEdit = {
  type: "message",
  message: { role: "toolResult", toolName: "edit", isError: false, toolCallId: "edit-1" },
};
const done = {
  type: "message",
  message: { role: "assistant", content: [{ type: "text", text: "Готово." }] },
};

function checkBranch(command: string, id = "check-1") {
  return [
    {
      type: "message",
      message: {
        role: "assistant",
        content: [{ type: "toolCall", id, name: "bash", arguments: { command } }],
      },
    },
    {
      type: "message",
      message: {
        role: "toolResult",
        toolName: "bash",
        toolCallId: id,
        isError: false,
        content: [{ type: "text", text: "ok" }],
      },
    },
  ];
}

function model(baseUrl: string) {
  return { model: { baseUrl }, sessionManager: { getBranch: () => [] as unknown[] } };
}

const completed = { outcome: "completed", context: { canContinue: false } };

for (const baseUrl of ["http://127.0.0.1:1234/v1", "https://api.example.com/v1"]) {
  await test(`typecheck gate: TS edit with only tests and no typecheck asks for typecheck (${baseUrl})`, async () => {
    const { hooks } = await hooksFor();
    const root = workspace({ typecheck: "tsc --noEmit", test: "node --test" });
    try {
      const branch: unknown[] = [user, tsEditCall, tsEdit, ...checkBranch("node --test"), done];
      const ctx = { ...model(baseUrl), cwd: root, sessionManager: { getBranch: () => branch } };
      const result = hooks.get("agent_before_settle")!(completed, ctx) as
        { continue?: boolean; entries?: { customType?: string; content?: string }[] } | undefined;
      assert.equal(result?.continue, true, "tests alone must not satisfy the typecheck gate");
      assert.equal(result?.entries?.[0]?.customType, "pi-gui.typecheck-gate");
      assert.match(result?.entries?.[0]?.content ?? "", /Run `typecheck` once/);
      assert.match(result?.entries?.[0]?.content ?? "", /do not install packages or chase it/i);
      // Bounded: a second settle for the same request does not loop.
      assert.equal(hooks.get("agent_before_settle")!(completed, ctx), undefined);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

await test("typecheck gate releases after a passing typecheck on the current revision", async () => {
  const { hooks } = await hooksFor();
  const root = workspace({ typecheck: "tsc --noEmit", test: "node --test" });
  try {
    const branch: unknown[] = [
      user,
      tsEditCall,
      tsEdit,
      ...checkBranch("node --test", "check-1"),
      ...checkBranch("pnpm run typecheck", "check-2"),
      done,
    ];
    const ctx = {
      ...model("http://127.0.0.1:1234/v1"),
      cwd: root,
      sessionManager: { getBranch: () => branch },
    };
    assert.equal(hooks.get("agent_before_settle")!(completed, ctx), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("typecheck gate re-arms after a later TS edit", async () => {
  const { hooks } = await hooksFor();
  const root = workspace({ typecheck: "tsc --noEmit" });
  try {
    const branch: unknown[] = [
      user,
      tsEditCall,
      tsEdit,
      ...checkBranch("pnpm run typecheck", "check-1"),
      done,
    ];
    const ctx = {
      ...model("http://127.0.0.1:1234/v1"),
      cwd: root,
      sessionManager: { getBranch: () => branch },
    };
    assert.equal(hooks.get("agent_before_settle")!(completed, ctx), undefined);
    branch.push(
      {
        type: "message",
        message: {
          role: "assistant",
          content: [
            { type: "toolCall", id: "edit-2", name: "edit", arguments: { path: "src/b.tsx" } },
          ],
        },
      },
      {
        type: "message",
        message: { role: "toolResult", toolName: "edit", isError: false, toolCallId: "edit-2" },
      },
      ...checkBranch("node --test", "check-3"),
      done,
    );
    const result = hooks.get("agent_before_settle")!(completed, ctx) as
      { continue?: boolean; entries?: { customType?: string }[] } | undefined;
    assert.equal(result?.continue, true, "a later TS edit re-arms the typecheck gate");
    assert.equal(result?.entries?.[0]?.customType, "pi-gui.typecheck-gate");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("typecheck gate does not fire without a declared typecheck script or for non-TS edits", async () => {
  const noScript = workspace({ test: "node --test" });
  const withScript = workspace({ typecheck: "tsc --noEmit" });
  try {
    // One extension instance per session: separate branches need separate hooks.
    const { hooks: hooksA } = await hooksFor();
    const branch: unknown[] = [user, tsEditCall, tsEdit, ...checkBranch("node --test"), done];
    const noScriptCtx = {
      ...model("http://127.0.0.1:1234/v1"),
      cwd: noScript,
      sessionManager: { getBranch: () => branch },
    };
    assert.equal(
      hooksA.get("agent_before_settle")!(completed, noScriptCtx),
      undefined,
      "no declared typecheck script -> no gate",
    );
    const { hooks: hooksB } = await hooksFor();
    const cssBranch: unknown[] = [
      user,
      {
        type: "message",
        message: {
          role: "assistant",
          content: [
            { type: "toolCall", id: "edit-9", name: "edit", arguments: { path: "styles.css" } },
          ],
        },
      },
      {
        type: "message",
        message: { role: "toolResult", toolName: "edit", isError: false, toolCallId: "edit-9" },
      },
      ...checkBranch("node --test"),
      done,
    ];
    const cssCtx = {
      ...model("https://api.example.com/v1"),
      cwd: withScript,
      sessionManager: { getBranch: () => cssBranch },
    };
    assert.equal(
      hooksB.get("agent_before_settle")!(completed, cssCtx),
      undefined,
      "non-TS edit -> no typecheck gate",
    );
  } finally {
    rmSync(noScript, { recursive: true, force: true });
    rmSync(withScript, { recursive: true, force: true });
  }
});

function guiCall(id: string, mutated: boolean) {
  return {
    type: "message",
    message: {
      role: "assistant",
      content: [{ type: "toolCall", id, name: "computer_use", arguments: { action: "click" } }],
    },
  };
}
function guiResult(id: string, mutated: boolean, verification?: { success: boolean }) {
  return {
    type: "message",
    message: {
      role: "toolResult",
      toolName: "computer_use",
      toolCallId: id,
      isError: false,
      details: {
        action: "pi_gui_computer_use",
        ...(mutated ? { computerUse: { mutated: true } } : {}),
        ...(verification ? { verification } : {}),
      },
    },
  };
}

await test("a GUI action without a passing computer_use check gets one advisory reminder", async () => {
  const { hooks } = await hooksFor();
  const ctx = {
    ...model("https://api.example.com/v1"),
    sessionManager: { getBranch: () => [] as unknown[] },
  };
  const branch: unknown[] = [user, guiCall("cu-1", true), guiResult("cu-1", true, undefined), done];
  const ctxWithBranch = { ...ctx, sessionManager: { getBranch: () => branch } };
  const result = hooks.get("agent_before_settle")!(completed, ctxWithBranch) as
    { continue?: boolean; entries?: { customType?: string; content?: string }[] } | undefined;
  assert.equal(result?.continue, true, "unverified GUI change triggers the reminder");
  assert.equal(result?.entries?.[0]?.customType, "pi-gui.gui-check-reminder");
  assert.match(result?.entries?.[0]?.content ?? "", /computer_use verification/);
  assert.match(
    result?.entries?.[0]?.content ?? "",
    /if the change was only a step and the result is unverified, say so/i,
  );
  assert.equal(
    hooks.get("agent_before_settle")!(completed, ctxWithBranch),
    undefined,
    "only one reminder per request",
  );
});

await test("a passing computer_use verification after the action satisfies the reminder", async () => {
  const { hooks } = await hooksFor();
  const branch: unknown[] = [
    user,
    guiCall("cu-1", true),
    guiResult("cu-1", true, undefined),
    guiResult("cu-1", false, { success: true }),
    done,
  ];
  const ctx = { ...model("http://127.0.0.1:1234/v1"), sessionManager: { getBranch: () => branch } };
  assert.equal(
    hooks.get("agent_before_settle")!(completed, ctx),
    undefined,
    "verified GUI change needs no reminder",
  );
});

await test("a read-only computer_use action does not trigger a verification reminder", async () => {
  const { hooks } = await hooksFor();
  const branch: unknown[] = [
    user,
    guiCall("cu-1", false),
    guiResult("cu-1", false, undefined),
    done,
  ];
  const ctx = {
    ...model("https://api.example.com/v1"),
    sessionManager: { getBranch: () => branch },
  };
  assert.equal(hooks.get("agent_before_settle")!(completed, ctx), undefined);
});
