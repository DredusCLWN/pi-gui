import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  selectSidePanel,
} from "../helpers/electron-app";

const PAGE = `<!doctype html>
<html><body>
  <h1>Preview body</h1>
  <button id="target">Target button</button>
</body></html>`;

/** Runs a script inside the preview guest, wherever it is currently loaded. */
function guestScript(
  harness: Awaited<ReturnType<typeof launchDesktop>>,
  code: string,
): Promise<unknown> {
  return harness.electronApp.evaluate(async ({ webContents }, source) => {
    const guest = webContents
      .getAllWebContents()
      .find((contents) => contents.getType() === "webview");
    if (!guest) return null;
    const result: unknown = await guest.executeJavaScript(source);
    return result;
  }, code);
}

test("localhost preview loads a page, picks an element and rejects a remote URL", async () => {
  test.setTimeout(120_000);
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const localUrl = `http://127.0.0.1:${port}/`;

  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("preview-panel");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Preview session");
    await selectSidePanel(window, "Preview");

    await window.getByTestId("preview-url").fill(localUrl);
    await window.getByTestId("preview-go").click();
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Preview body");

    await window.getByTestId("preview-pick").click();
    await expect.poll(() => guestScript(harness, "Boolean(window.__piPreviewPicker)")).toBe(true);
    await guestScript(harness, "document.getElementById('target').click()");

    const composer = window.getByTestId("composer");
    await expect(composer).toHaveValue(/#target/);
    await expect(composer).toHaveValue(/Target button/);

    await window.getByTestId("preview-url").fill("https://example.com");
    await window.getByTestId("preview-go").click();
    await expect(window.getByTestId("preview-error")).toContainText("localhost");
    expect(await guestScript(harness, "location.href")).toBe(localUrl);
  } finally {
    await harness.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
