import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  selectSidePanel,
  stubNextOpenDialog,
} from "../helpers/electron-app";

const ANNOTATE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAZUlEQVR42u3QQREAAAQAMEnkFFErcjh7rMAiq+ezECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgAABAu5b1+fSLOJPN7QAAAAASUVORK5CYII=";

/** Each load gets a fresh token so a reload is observable in the guest page. */
const TOKEN_SCRIPT = `<script>document.getElementById("token").textContent = String(Math.random());</script>`;

const PAGE_A = `<!doctype html>
<html><body>
  <h1>Browser body</h1>
  <a id="to-b" href="/b">Go to B</a>
  <button id="target">Target button</button>
  <span id="token"></span>
  ${TOKEN_SCRIPT}
</body></html>`;

const PAGE_B = `<!doctype html>
<html><body>
  <h1>Page B</h1>
  <span id="token"></span>
  ${TOKEN_SCRIPT}
</body></html>`;

/** Runs a script inside the Browser page, wherever the main process currently has it. */
function guestScript(
  harness: Awaited<ReturnType<typeof launchDesktop>>,
  code: string,
): Promise<unknown> {
  return harness.electronApp.evaluate(async ({ webContents }, source) => {
    const guest = webContents
      .getAllWebContents()
      .find((contents) => contents.getURL().startsWith("http://127.0.0.1:"));
    if (!guest) return null;
    const result: unknown = await guest.executeJavaScript(source);
    return result;
  }, code);
}

async function openLocalServer(): Promise<{ port: number; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    if (request.url === "/redir") {
      response.writeHead(302, { Location: "/" });
      response.end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(request.url === "/b" ? PAGE_B : PAGE_A);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("browser loads any http page, picks an element and rejects a non-web scheme", async () => {
  test.setTimeout(120_000);
  const server = await openLocalServer();
  const localUrl = `http://127.0.0.1:${server.port}/`;

  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("browser-panel");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Browser session");
    await selectSidePanel(window, "Browser");

    await window.getByTestId("browser-url").fill(localUrl);
    await window.getByTestId("browser-go").click();
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Browser body");

    await window.getByTestId("browser-pick").click();
    await expect.poll(() => guestScript(harness, "Boolean(window.__piBrowserPicker)")).toBe(true);
    await guestScript(harness, "document.getElementById('target').click()");

    const composer = window.getByTestId("composer");
    await expect(composer).toHaveValue(/#target/);
    await expect(composer).toHaveValue(/Target button/);

    await window.getByTestId("browser-url").fill("javascript:alert(1)");
    await window.getByTestId("browser-go").click();
    await expect(window.getByTestId("browser-error")).toContainText("http(s)");
    expect(await guestScript(harness, "location.href")).toBe(localUrl);
  } finally {
    await harness.close();
    await server.close();
  }
});

test("browser follows an HTTP redirect without surfacing an error", async () => {
  test.setTimeout(120_000);
  const server = await openLocalServer();
  const localUrl = `http://127.0.0.1:${server.port}/`;
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("browser-redirect");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Browser redirect");
    await selectSidePanel(window, "Browser");
    await window.getByTestId("browser-url").fill(`${localUrl}redir`);
    await window.getByTestId("browser-go").click();
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Browser body");
    expect(await guestScript(harness, "location.pathname")).toBe("/");
    await expect(window.getByTestId("browser-error")).toHaveCount(0);
  } finally {
    await harness.close();
    await server.close();
  }
});

test("browser follows links with back/forward/reload and walks history", async () => {
  test.setTimeout(120_000);
  const server = await openLocalServer();
  const localUrl = `http://127.0.0.1:${server.port}/`;

  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("browser-history");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Browser history");
    await selectSidePanel(window, "Browser");

    await window.getByTestId("browser-url").fill(localUrl);
    await window.getByTestId("browser-go").click();
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Browser body");
    await expect(window.getByTestId("browser-back")).toBeDisabled();

    await guestScript(harness, "document.getElementById('to-b').click()");
    await expect.poll(() => guestScript(harness, "location.pathname")).toBe("/b");
    await expect.poll(() => guestScript(harness, "document.body.innerText")).toContain("Page B");
    await expect(window.getByTestId("browser-back")).toBeEnabled();

    await window.getByTestId("browser-back").click();
    await expect.poll(() => guestScript(harness, "location.pathname")).toBe("/");
    await expect(window.getByTestId("browser-forward")).toBeEnabled();

    await window.getByTestId("browser-forward").click();
    await expect.poll(() => guestScript(harness, "location.pathname")).toBe("/b");
    await expect(window.getByTestId("browser-forward")).toBeDisabled();

    const tokenBefore = await guestScript(harness, "document.getElementById('token').textContent");
    await window.getByTestId("browser-reload").click();
    await expect
      .poll(async () => guestScript(harness, "document.getElementById('token').textContent"))
      .not.toBe(tokenBefore);
    expect(await guestScript(harness, "location.pathname")).toBe("/b");

    // The page belongs to the shared view, not to the panel DOM: switching
    // panels and coming back keeps the same page loaded.
    await selectSidePanel(window, "Files");
    await selectSidePanel(window, "Browser");
    expect(await guestScript(harness, "location.pathname")).toBe("/b");
    await expect(window.getByTestId("browser-url")).toHaveValue(/\/b$/);
  } finally {
    await harness.close();
    await server.close();
  }
});

async function browserViewVisibility(
  harness: Awaited<ReturnType<typeof launchDesktop>>,
): Promise<
  { visible: boolean; bounds: { x: number; y: number; width: number; height: number } }[]
> {
  return harness.electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const children = ((win?.contentView as unknown as { children?: Electron.View[] })?.children ??
      []) as Array<{
      getVisible?: () => boolean;
      getBounds?: () => { x: number; y: number; width: number; height: number };
    }>;
    return children.map((child) => ({
      visible: child.getVisible?.() ?? false,
      bounds: child.getBounds?.() ?? { x: 0, y: 0, width: 0, height: 0 },
    }));
  });
}

test("modal dialogs over the side panel are not blocked by the native browser view", async () => {
  test.setTimeout(120_000);
  const server = await openLocalServer();
  const localUrl = `http://127.0.0.1:${server.port}/`;
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("browser-modal-overlay");
  const imageDir = await mkdtemp(join(tmpdir(), "pi-gui-browser-modal-"));
  const imagePath = join(imageDir, "shot.png");
  await writeFile(imagePath, Buffer.from(ANNOTATE_PNG_BASE64, "base64"));
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await harness.electronApp.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.setSize(1100, 760);
    });
    await createNamedThread(window, "Browser modal");
    await selectSidePanel(window, "Browser");
    await window.getByTestId("browser-url").fill(localUrl);
    await window.getByTestId("browser-go").click();
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Browser body");
    await expect.poll(async () => (await browserViewVisibility(harness))[0]?.visible).toBe(true);

    await stubNextOpenDialog(harness, [imagePath]);
    await window.getByRole("button", { name: "Attach files" }).click();
    await window.getByRole("button", { name: "View shot.png" }).click();
    await window.getByTestId("image-draw-open").click();
    const frame = window.locator(".image-annotate__frame");
    await expect(frame).toBeVisible();
    const box = await frame.boundingBox();
    if (!box) throw new Error("The annotation frame has no box");
    await window.mouse.move(box.x + 10, box.y + 10);
    await window.mouse.down();
    await window.mouse.move(box.x + 35, box.y + 35);
    await window.mouse.up();
    const apply = window.getByTestId("image-annotate-apply");
    await expect(apply).toBeEnabled();
    const applyBox = await apply.boundingBox();
    if (!applyBox) throw new Error("The Apply button has no box");
    const stage = await window.getByTestId("browser-stage").boundingBox();
    if (!stage) throw new Error("The browser stage has no box");
    // The native page covers the side panel, which overlaps the centered Apply button:
    // leaving the view visible would swallow the click before the dialog receives it.
    expect(
      applyBox.x + applyBox.width > stage.x &&
        applyBox.x < stage.x + stage.width &&
        applyBox.y + applyBox.height > stage.y &&
        applyBox.y < stage.y + stage.height,
    ).toBe(true);

    await expect.poll(async () => (await browserViewVisibility(harness))[0]?.visible).toBe(false);
    await apply.click();
    await expect(window.getByTestId("image-annotate")).toHaveCount(0);
    await expect
      .poll(() => guestScript(harness, "document.body.innerText"))
      .toContain("Browser body");
    await expect.poll(async () => (await browserViewVisibility(harness))[0]?.visible).toBe(true);
  } finally {
    await harness.close();
    await server.close();
  }
});
