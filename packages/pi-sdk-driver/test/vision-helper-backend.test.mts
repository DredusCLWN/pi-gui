import assert from "node:assert/strict";
import test from "node:test";
import { LocalVisionBackend } from "../dist/vision-helper-backend.js";
import { toolMayChangeSource } from "../dist/tool-result-freshness.js";

await test("invalid or cancelled image requests never start downloads or a server", async () => {
  const backend = new LocalVisionBackend("unused-test-directory");
  await assert.rejects(
    backend.analyze({ type: "image", data: "x", mimeType: "text/plain" }, "Read"),
    /PNG/,
  );
  await assert.rejects(
    backend.analyze({ type: "image", data: "x".repeat(14_000_001), mimeType: "image/png" }, "Read"),
    /10 MB/,
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    backend.analyze({ type: "image", data: "x", mimeType: "image/png" }, "Read", controller.signal),
  );
  backend.close();
  assert.equal(toolMayChangeSource("analyze_image", undefined), false);
});
