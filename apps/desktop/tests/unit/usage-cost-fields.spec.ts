import { expect, test } from "@playwright/test";
import { addCostSplit, cacheSharePercent, costSplitOf } from "../../electron/usage-cost-fields";

test("cost split keeps input, output and cache reads separate", () => {
  const split = costSplitOf({ input: 3172, output: 771, cacheRead: 10240 });
  expect(split).toEqual({ inputTokens: 3172, outputTokens: 771, cacheReadTokens: 10240 });
  expect(cacheSharePercent(split)).toBe(72);
  expect(cacheSharePercent({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 })).toBe(0);
  const sum = addCostSplit(split, { inputTokens: 100, outputTokens: 20, cacheReadTokens: 0 });
  expect(sum).toEqual({ inputTokens: 3272, outputTokens: 791, cacheReadTokens: 10240 });
  expect(costSplitOf(undefined)).toEqual({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 });
});
