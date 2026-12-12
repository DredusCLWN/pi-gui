import { expect, test } from "@playwright/test";
import { join } from "node:path";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";

test("topbar shows hardware temperature chips right of the RAM chip", async () => {
  const profile = await makeUserDataDir();
  const agentDir = join(profile, "agent");
  const workspace = await makeWorkspace("header-temperatures");
  await seedAgentDir(agentDir);
  const harness = await launchDesktop(profile, {
    agentDir,
    initialWorkspaces: [workspace],
    testMode: "foreground",
  });
  try {
    const page = await harness.firstWindow();
    await harness.focusWindow();
    const temps = page.getByTestId("header-temperatures");
    await expect(temps).toBeVisible();
    for (const label of ["GPU", "CPU", "RAM", "SSD"]) {
      await expect(temps).toContainText(label);
    }
    // Every chip shows either a plausible reading or an explicit em-dash.
    const chips = temps.locator("span");
    await expect(chips).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      await expect(chips.nth(index).locator("strong")).toHaveText(/^(—|\d{1,3}°C)$/);
    }
    // The temperature cluster sits to the right of the RAM status chip.
    const memory = page.getByTestId("header-memory");
    const memoryBox = await memory.boundingBox();
    const tempsBox = await temps.boundingBox();
    expect(memoryBox).not.toBeNull();
    expect(tempsBox).not.toBeNull();
    expect(tempsBox!.x).toBeGreaterThanOrEqual(memoryBox!.x + memoryBox!.width);
    await page.screenshot({ path: test.info().outputPath("header-temperatures.png") });
  } finally {
    await harness.close();
  }
});
