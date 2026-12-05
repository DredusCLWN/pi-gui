import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  nativeComputerRequest,
  parseNativeComputerWindow,
} from "../../electron/computer-use/computer-use-windows";

import { preparePaintTestWindow } from "../helpers/computer-use-paint";

test("Paint native driver captures a selected window and probes independent pointer input", async () => {
  test.skip(process.platform !== "win32", "Windows Paint integration.");
  test.setTimeout(60_000);
  const helper = resolve(__dirname, "../../build/native/pi-computer-use-windows.exe");
  const { target, dir } = await preparePaintTestWindow(helper);
  const request = { handle: target.id.slice(6), identity: target.identity };
  const frame = parseNativeComputerWindow(
    await nativeComputerRequest(helper, { ...request, action: "inspect" }),
  );
  expect(frame.image).toBeTruthy();
  await writeFile(join(dir, "before.png"), Buffer.from(frame.image!, "base64"));
  // The actual Paint compatibility probe is separate from product input; no hidden fallback.
  await nativeComputerRequest(helper, {
    ...request,
    action: "drag",
    mode: "messages",
    geometry: frame.geometry,
    width: frame.width,
    height: frame.height,
    points: [
      { x: 250, y: 350 },
      { x: 330, y: 350 },
      { x: 400, y: 350 },
    ],
  });
  const after = parseNativeComputerWindow(
    await nativeComputerRequest(helper, { ...request, action: "inspect" }),
  );
  await writeFile(join(dir, "after-messages.png"), Buffer.from(after.image!, "base64"));
  expect(after.image, "Paint does not render the background-message stroke on this host").toBe(
    frame.image,
  );
  await nativeComputerRequest(helper, { ...request, action: "focus" });
  await nativeComputerRequest(helper, {
    ...request,
    action: "drag",
    geometry: frame.geometry,
    width: frame.width,
    height: frame.height,
    points: [
      { x: 250, y: 350 },
      { x: 330, y: 350 },
      { x: 400, y: 350 },
    ],
  });
  const native = parseNativeComputerWindow(
    await nativeComputerRequest(helper, { ...request, action: "inspect" }),
  );
  expect(native.image).not.toBe(frame.image);
  await writeFile(join(dir, "after-native.png"), Buffer.from(native.image!, "base64"));
  await nativeComputerRequest(helper, {
    ...request,
    action: "key",
    key: "Ctrl+Z",
    geometry: frame.geometry,
  });
  await writeFile(
    join(dir, "target.json"),
    JSON.stringify({ ...request, ...after, image: undefined }, null, 2),
  );
  console.log(`Paint compatibility evidence: ${dir}`);
  // The worker owns this fresh test document; screenshots remain in the evidence directory.
});
