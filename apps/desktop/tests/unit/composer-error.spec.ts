import { expect, test } from "@playwright/test";
import { describeComposerError } from "../../src/features/conversation/composer-error";

test("provider failures match error semantics rather than numbers or words inside other text", () => {
  expect(describeComposerError("Custom validator rejected 4090 records")).toBeNull();
  expect(describeComposerError("The networking policy rejected this action")).toBeNull();
  expect(describeComposerError("ECONNREFUSED 127.0.0.1:4090")?.title).toContain("unreachable");
  expect(describeComposerError("HTTP 409: service unavailable")?.title).toContain("unreachable");
});
