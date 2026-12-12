import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { LocalVisionBackend } from "../dist/vision-helper-backend.js";
import { toolMayChangeSource } from "../dist/tool-result-freshness.js";

await test(
  "Windows OCR preserves Russian evidence with or without a VLM description",
  { skip: process.platform !== "win32" },
  async (t) => {
    let languages: string;
    try {
      languages = execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]::AvailableRecognizerLanguages | Select-Object -ExpandProperty LanguageTag",
        ],
        { windowsHide: true, encoding: "utf8", timeout: 5000 },
      );
    } catch {
      t.skip("Windows OCR is not installed on this host");
      return;
    }
    if (!/^ru\b/m.test(languages)) {
      t.skip("Requires an installed Russian OCR language pack");
      return;
    }
    let unavailable = false;
    const server = createServer((_request, response) => {
      if (unavailable) {
        response.writeHead(500);
        response.end();
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ choices: [{ message: { content: "A dark error dialog." } }] }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const backend = new LocalVisionBackend("unused-test-directory");
    // Only external server startup is replaced; image validation, OCR and HTTP path are real.
    (backend as unknown as { start: () => Promise<unknown> }).start = async () => ({
      url: `http://127.0.0.1:${address.port}`,
      key: "test-key",
    });
    try {
      const data = (
        await readFile(new URL("./fixtures/ocr-dialog-ru.png", import.meta.url))
      ).toString("base64");
      const result = await backend.analyze(
        { type: "image", mimeType: "image/png", data },
        "Read the screenshot",
      );
      assert.match(result, /Ошибка подключения/);
      assert.match(result, /7319/);
      assert.match(result, /A dark error dialog/);
      assert.ok(result.length <= 4000);
      unavailable = true;
      const fallback = await backend.analyze(
        { type: "image", mimeType: "image/png", data },
        "Read the screenshot",
      );
      assert.match(fallback, /Ошибка подключения/);
      assert.match(fallback, /7319/);
      assert.match(fallback, /OCR text alone does not establish colors/);
    } finally {
      backend.close();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  },
);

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
