import assert from "node:assert/strict";
import test from "node:test";
import { planDag, validateDag } from "../dist/context-dag.js";
import { extractContextAnchors, resolveContextAnchor } from "../dist/context-anchors.js";

test("dag keeps order for dependencies and reports a cycle", () => {
  const steps = [
    { id: "a", dependsOn: [] },
    { id: "b", dependsOn: ["a"] },
    { id: "c", dependsOn: ["a", "b"] },
    { id: "d", dependsOn: [] },
  ];
  assert.deepEqual(validateDag(steps).issues, []);
  const levels = planDag(steps, 2);
  assert.deepEqual(levels, [
    { level: 0, steps: ["a", "d"] },
    { level: 1, steps: ["b"] },
    { level: 2, steps: ["c"] },
  ]);
  const cycle = validateDag([
    { id: "a", dependsOn: ["b"] },
    { id: "b", dependsOn: ["a"] },
  ]);
  assert.equal(cycle.ok, false);
  assert.match(cycle.issues.map((issue) => issue.detail).join(" "), /cycle/i);
  assert.equal(planDag([{ id: "b", dependsOn: ["missing"] }], 2).length, 0);
});

test("anchors point at native history entries and resolve within the branch", () => {
  const branch = [
    { type: "message", id: "e1", message: { role: "user", content: "Fix the cart" } },
    {
      type: "message",
      id: "e2",
      message: {
        role: "assistant",
        content: [
          { type: "toolCall", id: "call_1", name: "read", arguments: { path: "src/cart.js" } },
        ],
      },
    },
    {
      type: "message",
      id: "e3",
      message: {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "read",
        content: [{ type: "text", text: "export function applyDiscount() {}" }],
      },
    },
  ];
  const anchors = extractContextAnchors(branch as never);
  assert.deepEqual(
    anchors.map((anchor) => anchor.kind),
    ["entry", "entry", "toolResult"],
  );
  const first = anchors[0]!;
  assert.deepEqual(resolveContextAnchor(branch as never, { kind: "entry", ref: first.ref }), {
    found: true,
    text: "Fix the cart",
    chars: 12,
  });
  const resolved = resolveContextAnchor(branch as never, { kind: "toolResult", ref: "call_1" });
  assert.equal(resolved.found, true);
  assert.match(resolved.text ?? "", /applyDiscount/);
  assert.equal(resolveContextAnchor(branch as never, { kind: "entry", ref: "e404" }).found, false);
  assert.equal(
    resolveContextAnchor(branch as never, { kind: "toolResult", ref: "call_x" }).found,
    false,
  );
});
