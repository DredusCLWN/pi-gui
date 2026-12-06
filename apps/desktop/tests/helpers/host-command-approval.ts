import { expect, type Dialog, type Page } from "@playwright/test";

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
  decision: "accept" | "dismiss" = "accept",
) {
  await window.getByTestId("agent-permission-selector").click();
  const item = window.getByRole("menuitemradio", { name: label, exact: false });
  const selector = window.getByTestId("agent-permission-selector");
  if (label !== "Full access") {
    await item.click();
    await expect(selector).toHaveText(label);
    return;
  }
  if (decision === "dismiss") {
    const dismissed = new Promise<void>((resolve, reject) => {
      window.once("dialog", async (dialog) => {
        try {
          expect(dialog.message()).toContain("Full access");
          await dialog.dismiss();
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
    await item.click();
    await dismissed;
    return;
  }
  // The warning appears once per profile. Keep a listener for that case and
  // remove it after the switch so it cannot auto-accept a later permission dialog.
  const accept = async (dialog: Dialog) => {
    expect(dialog.message()).toContain("Full access");
    await dialog.accept();
  };
  window.on("dialog", accept);
  try {
    await item.click();
    await expect(selector).toHaveText(label);
  } finally {
    window.off("dialog", accept);
  }
}

/** Auto mode has no approval dialogs to synchronize on; observe the actual run boundary. */
export async function waitForAutomaticRun(window: Page) {
  const stop = window.getByRole("button", { name: "Stop run", exact: true });
  await expect(stop).toBeVisible();
  await expect(stop).toHaveCount(0, { timeout: 60_000 });
}
