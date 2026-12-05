import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

test("always uses VS Code dark and migrates saved appearance choices", async () => {
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("fixed-vscode-style");
  await writeFile(
    join(userDataDir, "ui-state.json"),
    JSON.stringify({
      version: 19,
      themeMode: "light",
      themePresetId: "nord",
      enableTransparency: true,
    }),
  );
  const launch = () =>
    launchDesktop(userDataDir, {
      initialWorkspaces: [workspacePath],
      scrubProviderEnv: true,
      testMode: "foreground",
    });
  for (let run = 0; run < 2; run++) {
    const harness = await launch();
    try {
      const window = await harness.firstWindow();
      await expect(window.locator("html")).toHaveAttribute("data-theme-preset", "vscode");
      await expect(window.locator("html")).toHaveClass(/dark/);
      const state = await getDesktopState(window);
      expect(state.themeMode).toBe("dark");
      expect(state.themePresetId).toBe("vscode");
      expect(state.enableTransparency).toBe(false);
      if (!(await window.getByTestId("settings-surface").isVisible())) {
        await window.getByRole("button", { name: "Settings", exact: true }).click();
      }
      await window.getByRole("button", { name: "General", exact: true }).click();
      await expect(window.getByRole("button", { name: "Appearance", exact: true })).toHaveCount(0);
      await expect(window.getByRole("combobox", { name: "Language", exact: true })).toBeVisible();
      await window.screenshot({ path: test.info().outputPath(`fixed-style-${run}.png`) });
    } finally {
      await harness.close();
    }
  }
});
