import { expect, type Page } from "@playwright/test";

/** Exercise the same explicit approval surface a user sees; never auto-approve dialogs. */
export async function approveHostCommand(window: Page, command: string) {
  const dialog = window.getByTestId("extension-dialog");
  await expect(dialog).toContainText(command);
  await expect(dialog).toContainText(/sandbox|host/i);
  await dialog.getByTestId("extension-dialog-confirm").click();
  await expect(dialog).toHaveCount(0);
}

export async function chooseAgentPermissionMode(
  window: Page,
  label: "Ask permission" | "Approve for me" | "Full access",
) {
  await window.getByTestId("agent-permission-selector").click();
  await window.getByRole("menuitemradio", { name: label, exact: false }).click();
  await expect(window.getByTestId("agent-permission-selector")).toHaveText(label);
}

/** Auto mode has no approval dialogs to synchronize on; observe the actual run boundary. */
export async function waitForAutomaticRun(window: Page) {
  const stop = window.getByRole("button", { name: "Stop run", exact: true });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveCount(0, { timeout: 60_000 });
}
