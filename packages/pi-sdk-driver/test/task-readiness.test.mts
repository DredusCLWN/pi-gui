import assert from "node:assert/strict";
import test from "node:test";
import { clampChecklistText, updateTaskReadiness } from "../dist/task-readiness.js";

const request = {
  id: "request",
  type: "message",
  message: { role: "user", content: "Fix the exporter" },
};
const criteria = [{ id: "build", check: "The project builds", status: "pending" }];

await test("saved acceptance criteria cannot be rewritten to match a changed implementation", () => {
  const state = updateTaskReadiness([request], {
    criteria: [
      { id: "export", check: "require('./solution.cjs') returns a function", status: "pending" },
    ],
  });
  const saved = { customType: "pi-gui.readiness.v1", data: state };
  assert.throws(
    () =>
      updateTaskReadiness([request, saved], {
        criteria: [
          {
            id: "export",
            check: "require('./solution.cjs').median returns a function",
            status: "pending",
          },
        ],
      }),
    /original.*contract|acceptance.*criteria/i,
  );
  assert.equal(
    updateTaskReadiness([request, saved], {}).criteria[0]?.check,
    state.criteria[0]?.check,
  );
});

await test("a status update names only the id and keeps the saved check", () => {
  // Session 01a245df: marking work done failed because check was repeated from memory.
  const state = updateTaskReadiness([request], { criteria });
  const saved = { customType: "pi-gui.readiness.v1", data: state };
  const updated = updateTaskReadiness([request, saved], {
    criteria: [{ id: "build", status: "blocked", reason: "Desktop app is not running" }],
  });
  assert.deepEqual(updated.criteria, [
    {
      id: "build",
      check: "The project builds",
      status: "blocked",
      reason: "Desktop app is not running",
    },
  ]);
  assert.throws(
    () => updateTaskReadiness([request], { criteria: [{ id: "build", status: "pending" }] }),
    /check \(1–180 characters\)/,
  );
});
const write = {
  type: "message",
  message: { role: "toolResult", toolName: "edit", isError: false, toolCallId: "edit1" },
};
const call = {
  type: "message",
  message: {
    role: "assistant",
    content: [
      { type: "toolCall", id: "check1", name: "bash", arguments: { command: "npm run build" } },
    ],
  },
};
const check = {
  type: "message",
  message: { role: "toolResult", toolName: "bash", isError: false, toolCallId: "check1" },
};
await test("GUI checks can verify only their matching criterion and later GUI input invalidates them", () => {
  const result = {
    type: "message",
    message: {
      role: "toolResult",
      toolName: "computer_use",
      toolCallId: "gui",
      isError: false,
      details: {
        verification: { success: true, check: "GUI element: Fixture text = done" },
        computerUse: { mutated: false },
      },
    },
  };
  const update = {
    criteria: [
      { id: "gui", check: "GUI element: Fixture text = done", status: "verified", evidence: "gui" },
    ],
  };
  const state = updateTaskReadiness([request, result], update);
  assert.equal(state.criteria[0]?.status, "verified");
  assert.throws(
    () =>
      updateTaskReadiness([request, result], {
        criteria: [{ id: "build", check: "Project builds", status: "verified", evidence: "gui" }],
      }),
    /relevance|criterion/i,
  );
  const saved = { customType: "pi-gui.readiness.v1", data: state };
  const observation = {
    ...result,
    message: {
      ...result.message,
      toolCallId: "observe",
      details: { computerUse: { mutated: false } },
    },
  };
  assert.equal(
    updateTaskReadiness([request, result, saved, observation], {}).criteria[0]?.status,
    "verified",
    "Read-only GUI observation must not invalidate evidence by itself.",
  );
  const mutation = {
    type: "message",
    message: {
      role: "toolResult",
      toolName: "computer_use",
      toolCallId: "click",
      isError: false,
      details: { computerUse: { mutated: true } },
    },
  };
  assert.equal(
    updateTaskReadiness([request, result, saved, mutation], {}).criteria[0]?.status,
    "pending",
  );
  const failedObservation = {
    ...result,
    message: {
      ...result.message,
      toolCallId: "later",
      details: {
        ...result.message.details,
        verification: { success: false, check: result.message.details.verification.check },
      },
    },
  };
  assert.equal(
    updateTaskReadiness([request, result, saved, failedObservation], {}).criteria[0]?.status,
    "pending",
  );
});

await test("deterministic file verification supplies evidence only when it actually succeeds", () => {
  const result = {
    type: "message",
    message: {
      role: "toolResult",
      toolName: "project_verify",
      toolCallId: "files",
      isError: false,
      details: { verification: { success: true, check: "files" } },
    },
  };
  const update = {
    criteria: [
      { id: "file", check: "Output file is present", status: "verified", evidence: "files" },
    ],
  };
  assert.equal(
    updateTaskReadiness([request, write, result], update).criteria[0]?.status,
    "verified",
  );
  assert.throws(
    () =>
      updateTaskReadiness(
        [request, write, { ...result, message: { ...result.message, isError: true } }],
        update,
      ),
    /successful check/,
  );
  assert.throws(
    () =>
      updateTaskReadiness(
        [request, write, { ...result, message: { ...result.message, details: {} } }],
        update,
      ),
    /successful check/,
  );
});

await test("verified criteria require a successful check after the last edit", () => {
  const pending = updateTaskReadiness([request], { criteria });
  const saved = { type: "custom", customType: "pi-gui.readiness.v1", data: pending };
  const update = { criteria: [{ ...criteria[0], status: "verified", evidence: "check1" }] };
  const state = updateTaskReadiness([request, saved, write, call, check], update);
  assert.equal(state.criteria[0]?.status, "verified");
  assert.throws(
    () =>
      updateTaskReadiness(
        [request, saved, write, call, { ...check, message: { ...check.message, isError: true } }],
        update,
      ),
    /successful check/,
  );
  assert.throws(
    () => updateTaskReadiness([request, saved, call, check, write], update),
    /after the last edit/,
  );
  assert.throws(() => updateTaskReadiness([request, saved], update), /successful check/);
  const echo = {
    ...call,
    message: {
      ...call.message,
      content: [{ ...call.message.content[0], arguments: { command: "echo npm run build" } }],
    },
  };
  assert.throws(
    () => updateTaskReadiness([request, saved, echo, check], update),
    /successful check/,
  );
});

await test("later edits invalidate evidence and new user requests have separate criteria", () => {
  const done = updateTaskReadiness([request, write, call, check], {
    criteria: [{ ...criteria[0], status: "verified", evidence: "check1" }],
  });
  const saved = { type: "custom", customType: "pi-gui.readiness.v1", data: done };
  assert.equal(
    updateTaskReadiness([request, write, call, check, saved, write], {}).criteria[0]?.status,
    "pending",
  );
  assert.throws(
    () => updateTaskReadiness([request, saved, { ...request, id: "other" }], {}),
    /criteria/,
  );
  assert.throws(
    () =>
      updateTaskReadiness([request], { criteria: [{ ...criteria[0], status: "not_applicable" }] }),
    /reason/,
  );
  assert.throws(
    () =>
      updateTaskReadiness([request, call, check], {
        criteria: [{ ...criteria[0], status: "verified", evidence: "edit1" }],
      }),
    /successful check/,
  );
});

await test("custom verification commands need an explanation and old-task evidence is rejected", () => {
  const custom = {
    ...call,
    message: {
      ...call.message,
      content: [
        { ...call.message.content[0], arguments: { command: "node scripts/verify-export.js" } },
      ],
    },
  };
  const update = {
    criteria: [
      {
        ...criteria[0],
        status: "verified",
        evidence: "check1",
        reason: "Checks exported JSON against the schema",
      },
    ],
  };
  assert.equal(
    updateTaskReadiness([request, custom, check], update).criteria[0]?.status,
    "verified",
  );
  assert.throws(
    () => updateTaskReadiness([request, custom, check, { ...request, id: "next" }], update),
    /after the last edit/,
  );
});

await test("a no-op command cannot verify a criterion even with a reason", () => {
  for (const command of [
    "true",
    "exit 0",
    'powershell -NoProfile -Command "exit 0"',
    'node -e "process.exit(0)"',
  ]) {
    const noop = {
      ...call,
      message: {
        ...call.message,
        content: [{ ...call.message.content[0], arguments: { command } }],
      },
    };
    assert.throws(
      () =>
        updateTaskReadiness([request, noop, check], {
          criteria: [
            {
              ...criteria[0],
              status: "verified",
              evidence: "check1",
              reason: "Custom check",
            },
          ],
        }),
      /successful check/,
      command,
    );
  }
});

await test("checkpoints retain stage and next step, with explicit continuation across requests", () => {
  const state = updateTaskReadiness([request], {
    criteria,
    stage: "Implementing",
    next: "Run the exporter test",
  });
  const saved = { type: "custom", customType: "pi-gui.readiness.v1", data: state };
  const followup = { ...request, id: "continue" };
  const resumed = updateTaskReadiness([request, saved, followup], { resume: true });
  assert.equal(resumed.stage, "Implementing");
  assert.equal(resumed.next, "Run the exporter test");
  assert.equal(resumed.taskId, "request");
  assert.equal(resumed.requestId, "continue");
  assert.throws(() => updateTaskReadiness([request, saved], { stage: "x".repeat(181) }), /stage/);
});

await test("shell commands invalidate old evidence even when a command fails after writing", () => {
  const done = updateTaskReadiness([request, call, check], {
    criteria: [{ ...criteria[0], status: "verified", evidence: "check1" }],
  });
  const saved = { type: "custom", customType: "pi-gui.readiness.v1", data: done };
  for (const isError of [false, true]) {
    const shell = {
      type: "message",
      message: { role: "toolResult", toolName: "powershell", toolCallId: "mutate", isError },
    };
    assert.equal(
      updateTaskReadiness([request, call, check, saved, shell], {}).criteria[0]?.status,
      "pending",
    );
  }
});

await test("unrelated build evidence cannot verify behavior without an explanation", () => {
  assert.throws(
    () =>
      updateTaskReadiness([request, call, check], {
        criteria: [
          { id: "utf8", check: "Exporter preserves UTF-8", status: "verified", evidence: "check1" },
        ],
      }),
    /explain|reason|relevance/i,
  );
});

await test("a nonempty file assertion cannot stand in for a passing build", () => {
  const files = {
    type: "message",
    message: {
      role: "toolResult",
      toolName: "project_verify",
      toolCallId: "files",
      isError: false,
      details: { verification: { success: true, check: "files" } },
    },
  };
  assert.throws(
    () =>
      updateTaskReadiness([request, files], {
        criteria: [{ ...criteria[0], status: "verified", evidence: "files" }],
      }),
    /relevance|match/i,
  );
  const oldSaved = {
    type: "custom",
    customType: "pi-gui.readiness.v1",
    data: {
      taskId: "request",
      criteria: [{ ...criteria[0], status: "verified", evidence: "files" }],
    },
  };
  assert.equal(updateTaskReadiness([request, files, oldSaved], {}).criteria[0]?.status, "pending");
});

await test("independent checks remain usable when the runtime observed unchanged source metadata", () => {
  const stable = {
    ...check,
    message: { ...check.message, details: { piGuiWorkspace: { changed: false } } },
  };
  const secondCall = {
    ...call,
    message: {
      ...call.message,
      content: [
        { type: "toolCall", id: "check2", name: "bash", arguments: { command: "npm test" } },
      ],
    },
  };
  const secondResult = { ...stable, message: { ...stable.message, toolCallId: "check2" } };
  const result = updateTaskReadiness([request, call, stable, secondCall, secondResult], {
    criteria: [
      { id: "build", check: "The build passes", status: "verified", evidence: "check1" },
      { id: "test", check: "The tests pass", status: "verified", evidence: "check2" },
    ],
  });
  assert.deepEqual(
    result.criteria.map((row) => row.status),
    ["verified", "verified"],
  );
});

// Session 01a247f7: a 200+ character stage and next were rejected twice and the run stalled on
// discovery. The limit is cosmetic; clamping keeps the checkpoint update valid.
await test("over-long checkpoint text is clamped instead of rejecting the call", () => {
  const long = "Discovery of the temperature widget ".repeat(8).trim();
  const clamped = clampChecklistText({ stage: long, next: long }) as {
    stage: string;
    next: string;
  };
  assert.equal(clamped.stage.length, 180);
  assert.equal(clamped.next.length, 180);
  assert.match(clamped.stage, /…$/);
  assert.deepEqual(clampChecklistText({ stage: "fix", next: "" }), { stage: "fix", next: "" });
  assert.equal(clampChecklistText(null), null);
});
