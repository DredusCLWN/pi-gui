import { expect, test } from "@playwright/test";
import { responseDetails } from "../../src/features/conversation/response-details";
import { toolFailure } from "../../src/features/conversation/tool-error";

test("message metrics contain only work duration, input/output tokens and throughput", () => {
  expect(
    responseDetails({
      durationMs: 2500,
      input: 20,
      output: 100,
      model: "hidden-model",
      cacheRead: 999,
      toolCount: 7,
      firstChunkMs: 10,
      reports: 4,
      stopReason: "stop",
    }),
  ).toBe("Worked for 2.5 s · 20 input · 100 output · 40.0 tok/s avg");
  expect(responseDetails({ durationMs: 0, input: 0, output: 0 })).toBe(
    "Worked for 0.0 s · 0 input · 0 output",
  );
  expect(responseDetails({ input: 10 })).toBe("10 input");
  expect(responseDetails(undefined)).toBe("");
});

test("failed commands show the actual exception instead of preceding stdout", () => {
  expect(
    toolFailure({
      kind: "tool",
      id: "t",
      callId: "t",
      toolName: "bash",
      status: "error",
      label: "Ran python",
      createdAt: "",
      detail: "['_class_', '_dict_']",
      output: {
        content: [
          {
            type: "text",
            text: "['_class_', '_dict_']\nTraceback (most recent call last):\n  File \"main.py\", line 2\nTypeError: expected bytes, got str\nProcess exited with code 1",
          },
        ],
      },
    }),
  ).toEqual({ title: "Command failed", summary: "TypeError: expected bytes, got str" });
});
