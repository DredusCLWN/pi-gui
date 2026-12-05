import assert from "node:assert/strict";
import test from "node:test";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import {
  localWorkflowCheckpointExtension,
  toolFailureLesson,
} from "../dist/local-workflow-checkpoint.js";

type Handler = (event: unknown, ctx: unknown) => unknown;
type HookResult = {
  block: boolean;
  reason: string;
  terminate?: boolean;
  content: { type: string; text?: string }[];
  isError?: boolean;
};
async function setup(
  baseUrl = "http://127.0.0.1:47831/v1",
  active = ["read", "task_checklist"],
  registered = ["read", "task_checklist"],
  branch: unknown[] = [],
) {
  const hooks = new Map<string, Handler>();
  const messages: unknown[] = [];
  await localWorkflowCheckpointExtension({
    on(name: string, handler: Handler) {
      hooks.set(name, handler);
    },
    getActiveTools: () => active,
    getAllTools: () => registered.map((name) => ({ name })),
    sendMessage(message: unknown) {
      messages.push(message);
    },
  } as unknown as Parameters<ExtensionFactory>[0]);
  const ctx = {
    model: { baseUrl },
    abort() {},
    sessionManager: { getBranch: () => branch },
  };
  return {
    ctx,
    messages,
    call: (event: unknown) => hooks.get("tool_call")!(event, ctx) as HookResult,
    result: (event: unknown) => hooks.get("tool_result")!(event, ctx) as HookResult,
    reset: () => hooks.get("before_agent_start")!({}, ctx),
    nextTurn: () => hooks.get("turn_start")!({}, ctx),
  };
}
const readResult = (i: number) => ({
  toolName: "read",
  isError: false,
  input: { path: `file${i}.ts` },
  content: [{ type: "text", text: `unique content ${i}` }],
});
async function explore(h: Awaited<ReturnType<typeof setup>>) {
  for (let i = 0; i < 24; i++) h.result(readResult(i));
}
await test("varied reads require a task checkpoint without forcing edits", async () => {
  const h = await setup();
  await explore(h);
  const result = h.call({ toolName: "read", input: { path: "another.ts" } });
  assert.equal(result?.block, true);
  assert.match(result.reason, /task_checklist/);
  assert.match(result.reason, /does not authorize edits/i);
  assert.equal(h.call({ toolName: "task_checklist", input: {} }), undefined);
  h.result({
    toolName: "task_checklist",
    isError: false,
    content: [],
    details: { stage: "Findings recorded", next: "Inspect missing IPC handler", criteria: [] },
  });
  assert.equal(h.call({ toolName: "read", input: { path: "ipc.ts" } }), undefined);
  await explore(h);
  h.result({
    toolName: "task_checklist",
    isError: false,
    content: [],
    details: { stage: "Findings recorded", next: "Inspect missing IPC handler", criteria: [] },
  });
  assert.equal(h.call({ toolName: "read", input: {} }).block, true);
});
await test("successful changes and new requests reset checkpoint pressure; failures do not", async () => {
  const h = await setup();
  await explore(h);
  h.result({ toolName: "edit", isError: true, content: [] });
  assert.equal(h.call({ toolName: "read", input: {} }).block, true);
  h.result({ toolName: "edit", isError: false, content: [] });
  assert.equal(h.call({ toolName: "read", input: {} }), undefined);
  await explore(h);
  h.reset();
  assert.equal(h.call({ toolName: "read", input: {} }), undefined);
});
await test("cloud routes and independent sessions are unaffected", async () => {
  const cloud = await setup("https://api.example.invalid/v1");
  await explore(cloud);
  assert.equal(cloud.call({ toolName: "read", input: {} }), undefined);
  const first = await setup();
  await explore(first);
  const second = await setup();
  assert.equal(second.call({ toolName: "read", input: {} }), undefined);
});
await test(
  "simple Windows shell reads use the active tracked read tool; processing remains available",
  { skip: process.platform !== "win32" },
  async () => {
    const h = await setup();
    assert.match(
      h.call({ toolName: "bash", input: { command: "Get-Content 'src/settings.ts'" } }).reason,
      /read.*src\/settings.ts/,
    );
    assert.equal(
      h.call({ toolName: "bash", input: { command: "Get-Content stats.json | ConvertFrom-Json" } }),
      undefined,
    );
    assert.equal(
      h.call({ toolName: "bash", input: { command: "Get-Content source.ts; npm test" } }),
      undefined,
    );
    const shellOnly = await setup(undefined, []);
    assert.equal(
      shellOnly.call({ toolName: "bash", input: { command: "Get-Content file.ts" } }),
      undefined,
    );
  },
);
await test("failed shell results keep their output and receive an actionable lesson", async () => {
  const h = await setup();
  const failure = {
    toolName: "bash",
    isError: true,
    content: [
      {
        type: "text" as const,
        text: "Get-Content: A parameter cannot be found that matches parameter name 'Offset'.",
      },
    ],
    details: { exitCode: 1 },
  };
  const result = h.result(failure);
  assert.deepEqual(result.content[0], failure.content[0]);
  assert.match(JSON.stringify(result.content), /read.*offset/i);
  assert.equal(result.isError, undefined);
  assert.equal(h.result({ ...failure, isError: false }), undefined);
});

await test("unchanged timestamps do not fake checkpoint progress, and ignored reminders stop exploration", async () => {
  const h = await setup();
  const state = { stage: "Analysis", next: "Inspect IPC", criteria: [], updatedAt: "old" };
  h.result({ toolName: "task_checklist", isError: false, details: state, content: [] });
  await explore(h);
  h.result({
    toolName: "task_checklist",
    isError: false,
    details: { ...state, updatedAt: "new" },
    content: [],
  });
  assert.equal(h.call({ toolName: "read", input: {} }).block, true);
  h.nextTurn();
  assert.equal(h.call({ toolName: "grep", input: {} }).terminate, undefined);
  h.nextTurn();
  assert.equal(h.call({ toolName: "ls", input: {} }).terminate, true);
  const stopped = h.messages.at(-1) as { customType: string; display: boolean; content: string };
  assert.equal(stopped.customType, "pi-gui.run-stopped");
  assert.equal(stopped.display, true);
  assert.match(stopped.content, /without a changed task checkpoint/);
});

await test("rewording next keeps ignored-reminder strikes; a new stage or criterion status clears them", async () => {
  const h = await setup();
  const state = {
    stage: "Filtering fixture models",
    criteria: [{ id: "filter", status: "pending" }],
  };
  const save = (next: string, patch: object = {}) =>
    h.result({
      toolName: "task_checklist",
      isError: false,
      details: { ...state, next, ...patch },
      content: [],
    });
  // Session 01a245df: five reminders in one run, each answered by a reworded next.
  await explore(h);
  assert.equal(h.call({ toolName: "read", input: {} }).terminate, undefined);
  save("Find how models are aggregated");
  await explore(h);
  assert.equal(h.call({ toolName: "read", input: {} }).terminate, undefined);
  save("Inspect usage-store/view model aggregation to add exclusion filter");
  await explore(h);
  assert.equal(h.call({ toolName: "read", input: {} }).terminate, undefined);
  save("Decide filter approach in usage-sessions or the aggregate layer");
  await explore(h);
  assert.equal(h.call({ toolName: "read", input: {} }).terminate, true);

  const progressing = await setup();
  const progress = (details: object) =>
    progressing.result({ toolName: "task_checklist", isError: false, details, content: [] });
  for (const change of [
    { ...state, next: "Find aggregation" },
    { ...state, next: "Narrowed", stage: "Implementing the filter" },
    { ...state, next: "Narrowed again", criteria: [{ id: "filter", status: "verified" }] },
  ]) {
    await explore(progressing);
    assert.equal(
      progressing.call({ toolName: "read", input: {} }).terminate,
      undefined,
      JSON.stringify(change),
    );
    progress(change);
  }
});

await test("unknown workspace effects cannot hide 24 shell reads like the reported session", async () => {
  for (const workspace of [
    { changed: true },
    { changed: true, fingerprint: "after" },
    { changed: true, changeState: "unknown" },
    { changed: true, changeState: "unknown", fingerprint: "after" },
  ]) {
    const h = await setup();
    for (let i = 0; i < 24; i++)
      h.result({ ...readResult(i), toolName: "bash", details: { piGuiWorkspace: workspace } });
    assert.equal(h.call({ toolName: "read", input: {} })?.block, true, JSON.stringify(workspace));
  }
});

await test("a confirmed shell source change allows more exploration", async () => {
  const h = await setup();
  await explore(h);
  h.result({
    toolName: "bash",
    isError: false,
    details: { piGuiWorkspace: { changed: true, changeState: "changed", fingerprint: "after" } },
    content: [],
  });
  assert.equal(h.call({ toolName: "read", input: {} }), undefined);
});

await test("observed PowerShell failures get specific lessons without inventing success", () => {
  assert.match(
    toolFailureLesson("Select-Object: Missing argument for parameter First")!,
    /requires a number/,
  );
  assert.match(
    toolFailureLesson("Measure-Object: AmbiguousParameterSet")!,
    /bytes, not line count/,
  );
  assert.match(toolFailureLesson("ParserError TerminatorExpectedAtEndOfString")!, /quoting once/);
  assert.match(toolFailureLesson("PathNotFound: src/missing.ts")!, /actual returned path/);
  assert.match(
    toolFailureLesson(
      'Select-String : Не удается найти параметр, соответствующий имени параметра "Recurse". строка:2 знак:118',
    )!,
    /has no -Recurse parameter/,
  );
  assert.equal(toolFailureLesson("Tests passed"), undefined);
});

await test(
  "read routing is a one-time nudge, preserving explicitly retried shell semantics",
  { skip: process.platform !== "win32" },
  async () => {
    const h = await setup();
    const command = { toolName: "powershell", input: { command: "Get-Content 'file.txt'" } };
    assert.equal(h.call(command).block, true);
    assert.equal(h.call(command), undefined);
    h.reset();
    assert.equal(h.call(command).block, true);
  },
);

await test("known source-replacement shell scripts route to edit while ordinary checks stay available", async () => {
  const h = await setup(undefined, ["read", "edit", "write"]);
  const command = {
    toolName: "powershell",
    input: {
      command:
        "node -e \"const fs=require('fs');let s=fs.readFileSync('stats.cjs','utf8');s=s.replace('old','new');fs.writeFileSync('stats.cjs',s)\"",
    },
  };
  assert.match(h.call(command).reason, /edit.*write/);
  assert.match(
    h.call({
      toolName: "powershell",
      input: { command: "@'\nmodule.exports=1;\n'@ | Set-Content -Path stats.cjs -Encoding UTF8" },
    }).reason,
    /edit.*write/,
  );
  assert.equal(
    h.call({ toolName: "powershell", input: { command: "node --test stats.test.cjs" } }),
    undefined,
  );
});

await test("parallel tool batches reserve exploration slots before results arrive", async () => {
  const h = await setup();
  for (let i = 0; i < 24; i++)
    assert.equal(
      h.call({ toolCallId: `read-${i}`, toolName: "read", input: { path: `f${i}.ts` } }),
      undefined,
    );
  assert.equal(
    h.call({ toolCallId: "overflow", toolName: "read", input: { path: "f24.ts" } }).block,
    true,
  );
  h.result({ ...readResult(0), toolCallId: "read-0" });
  assert.equal(h.call({ toolCallId: "still-full", toolName: "read", input: {} }).block, true);
  h.result({
    toolName: "task_checklist",
    isError: false,
    details: { stage: "Recorded evidence", next: "Inspect final file", criteria: [] },
    content: [],
  });
  assert.equal(h.call({ toolCallId: "next-stage", toolName: "read", input: {} }), undefined);
});

await test("calls blocked by this extension do not consume exploration slots", async () => {
  const replacement = {
    toolName: "powershell",
    input: {
      command:
        "node -e \"const fs=require('fs');let s=fs.readFileSync('stats.cjs','utf8');s=s.replace('old','new');fs.writeFileSync('stats.cjs',s)\"",
    },
  };
  const redirected = await setup(undefined, ["read", "edit", "task_checklist"]);
  assert.equal(redirected.call({ ...replacement, toolCallId: "redirected" }).block, true);
  redirected.result({
    ...replacement,
    toolCallId: "redirected",
    isError: true,
    content: [
      { type: "text", text: "Use the active edit or write tool for this source replacement" },
    ],
  });
  for (let i = 0; i < 23; i++) redirected.result({ ...readResult(i), toolCallId: `read-${i}` });
  assert.equal(redirected.call({ toolName: "read", input: { path: "last.ts" } }), undefined);
  redirected.result({ ...readResult(23), toolCallId: "read-23" });
  assert.equal(redirected.call({ toolName: "read", input: { path: "overflow.ts" } }).block, true);
});

await test("an unregistered checklist disables the guard; a deferred one keeps it with a tool_search hint", async () => {
  const unregistered = await setup(undefined, ["read"], ["read"]);
  await explore(unregistered);
  assert.equal(unregistered.call({ toolName: "read", input: {} }), undefined);
  const deferred = await setup(undefined, ["read"]);
  await explore(deferred);
  const reminder = deferred.call({ toolName: "read", input: {} });
  assert.equal(reminder.block, true);
  assert.match(reminder.reason, /tool_search/);
});

await test("parallel blocked calls receive one reminder per turn, not multiple ignored-reminder strikes", async () => {
  const h = await setup();
  await explore(h);
  for (let i = 0; i < 5; i++)
    assert.equal(
      h.call({ toolName: "read", toolCallId: `blocked-${i}`, input: {} }).terminate,
      undefined,
    );
});

// Copied from a session where the model wrote this notice into a new file with an invented ID.
const omissionNotice =
  '[Historical data omitted from this request. Recover with transcript_output({"id":"call_2e36bddcfbe047a1a6c97d2d","source":"arguments","field":"/content","offset":0}); load it with tool_search first.]';
const sourceCall = (id: string, name: string, path: string, args: object) => ({
  id: `entry-${id}`,
  type: "message",
  message: {
    role: "assistant",
    content: [{ type: "toolCall", id, name, arguments: { path, ...args } }],
  },
});
// Saved sessions mark failures with isError and leave successful results unmarked.
const sourceOutcome = (toolCallId: string, failed = false) => ({
  type: "message",
  message: {
    role: "toolResult",
    toolCallId,
    toolName: "write",
    ...(failed ? { isError: true } : {}),
    content: [],
  },
});
const sourceHistory = [
  sourceCall("failed-write", "write", "view.tsx", { content: "broken" }),
  sourceOutcome("failed-write", true),
  sourceCall("real-write", "write", "view.tsx", { content: "real content" }),
  sourceOutcome("real-write"),
  sourceCall("css-write", "write", "styles.css", { content: "real css" }),
  sourceOutcome("css-write"),
];
const sourceTools = ["read", "edit", "write"];

await test("a write or edit that copies the omission notice is blocked before the file changes and names the real earlier write", async () => {
  const h = await setup(undefined, sourceTools, sourceTools, sourceHistory);
  const write = h.call({
    toolName: "write",
    toolCallId: "copy-1",
    input: { path: "view.tsx", content: omissionNotice },
  });
  assert.equal(write?.block, true);
  assert.match(write.reason, /nothing was written/i);
  assert.match(write.reason, /"id":"real-write"/);
  assert.doesNotMatch(write.reason, /failed-write|css-write|call_2e36bdd/);
  for (const input of [
    { path: "view.tsx", edits: [{ oldText: "old", newText: omissionNotice }] },
    { path: "view.tsx", oldText: "old", newText: `${omissionNotice}\n` },
  ]) {
    const edit = h.call({ toolName: "edit", toolCallId: "copy-2", input });
    assert.equal(edit?.block, true);
    assert.match(edit.reason, /nothing was changed/i);
    assert.match(edit.reason, /"id":"real-write"/);
  }
});

await test("repairing a notice on disk, quoting it in code and ordinary writes stay allowed", async () => {
  const h = await setup(undefined, sourceTools, sourceTools, sourceHistory);
  assert.equal(
    h.call({
      toolName: "edit",
      input: { path: "view.tsx", edits: [{ oldText: omissionNotice, newText: "real content" }] },
    }),
    undefined,
  );
  assert.equal(
    h.call({
      toolName: "write",
      input: { path: "spec.ts", content: `const notice = ${JSON.stringify(omissionNotice)};` },
    }),
    undefined,
  );
  assert.equal(
    h.call({ toolName: "write", input: { path: "view.tsx", content: "real content" } }),
    undefined,
  );
});

await test("a copied notice for a never-written path asks for composed content, and cloud routes stay untouched", async () => {
  const h = await setup(undefined, sourceTools, sourceTools, sourceHistory);
  const result = h.call({ toolName: "write", input: { path: "new.ts", content: omissionNotice } });
  assert.equal(result?.block, true);
  assert.match(result.reason, /No earlier write to this path/);
  assert.doesNotMatch(result.reason, /real-write/);
  const cloud = await setup(
    "https://api.example.invalid/v1",
    sourceTools,
    sourceTools,
    sourceHistory,
  );
  assert.equal(
    cloud.call({ toolName: "write", input: { path: "view.tsx", content: omissionNotice } }),
    undefined,
  );
});
