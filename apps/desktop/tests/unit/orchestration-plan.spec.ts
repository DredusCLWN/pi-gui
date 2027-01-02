import { expect, test } from "@playwright/test";
import { planOrchestration } from "../../electron/orchestration/orchestration-plan";

test("orchestration plan orders steps by dependencies and caps parallel width", () => {
  const plan = planOrchestration(2, [
    { id: "a", goal: "g", dependsOn: [] },
    { id: "b", goal: "g", dependsOn: ["a"] },
    { id: "c", goal: "g", dependsOn: ["a", "b"] },
    { id: "d", goal: "g", dependsOn: [] },
  ]);
  expect(plan.ok).toBe(true);
  expect(plan.levels).toEqual([["a", "d"], ["b"], ["c"]]);
});

test("orchestration plan reports cycles and unknown dependencies", () => {
  const cyclic = planOrchestration(2, [
    { id: "a", goal: "g", dependsOn: ["b"] },
    { id: "b", goal: "g", dependsOn: ["a"] },
  ]);
  expect(cyclic.ok).toBe(false);
  expect(cyclic.issues.join(" ")).toContain("cycle");
  const unknown = planOrchestration(2, [{ id: "a", goal: "g", dependsOn: ["missing"] }]);
  expect(unknown.ok).toBe(false);
  expect(unknown.levels).toEqual([]);
  expect(unknown.issues.join(" ")).toContain("unknown dependency");
});
