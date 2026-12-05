import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

test("migrates saved appearance choices and exposes the Appearance page", async () => {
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
      expect(state.uiScalePercent).toBe(100);
      if (!(await window.getByTestId("settings-surface").isVisible())) {
        await window.getByRole("button", { name: "Settings", exact: true }).click();
      }
      // The Appearance page is back, now hosting the interface size control.
      const appearance = window.getByRole("button", { name: "Appearance", exact: true });
      await expect(appearance).toBeVisible();
      await appearance.click();
      await expect(window.getByTestId("settings-scale-slider")).toBeVisible();
      await expect(window.getByTestId("settings-scale-value")).toHaveText("100%");
      await expect(window.getByTestId("settings-scale-reset")).toBeDisabled();
      await window.screenshot({ path: test.info().outputPath(`appearance-${run}.png`) });
    } finally {
      await harness.close();
    }
  }
});
