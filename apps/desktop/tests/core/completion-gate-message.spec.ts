import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  waitForSelectedSessionReady,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";
import { sessionFilePathFromCatalog } from "../helpers/session-file";

const CONTENT =
  "You changed source files without a successful check after the last edit. Run one targeted standalone test, build, typecheck, or executable probe now and report its command and result.";

test("pi-gui.completion-gate renders as a quiet localized status line, not the raw i18n key", async () => {
  test.setTimeout(120_000);
  const { SessionManager } = await import("@earendil-works/pi-coding-agent");
  const profile = await makeUserDataDir();
  const workspace = await makeWorkspace("completion-gate-message");
  const first = await launchDesktop(profile, {
    initialWorkspaces: [workspace],
    testMode: "background",
  });
  let target: { workspaceId: string; sessionId: string };
  try {
    const page = await first.firstWindow();
    await createNamedThread(page, "Completion gate fixture");
    const state = await getDesktopState(page);
    target = { workspaceId: state.selectedWorkspaceId, sessionId: state.selectedSessionId };
  } finally {
    await first.close();
  }

  const file = await sessionFilePathFromCatalog(profile, target);
  const manager = SessionManager.open(file);
  manager.appendCustomMessageEntry("pi-gui.completion-gate", CONTENT, true);

  const second = await launchDesktop(profile, { testMode: "background" });
  try {
    const page = await second.firstWindow();
    await waitForWorkspaceByPath(page, workspace);
    await waitForSelectedSessionReady(page, target);

    const row = page.getByTestId("timeline-custom-message");
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute("data-custom-type", "pi-gui.completion-gate");
    await expect(row).toHaveClass(/timeline-item--completion-gate/);
    // One quiet status line, like the working/turn markers: no chip, card, or details toggle.
    const line = row.locator(".timeline-activity--completion-gate .timeline-activity__label");
    await expect(line).toHaveText("Checking requirements");
    await expect(row.locator(".timeline-item__goal-continuation-chip")).toHaveCount(0);
    await expect(row.locator(".timeline-item__goal-continuation-details")).toHaveCount(0);
    // The service text stays on the title tooltip, never as a chat paragraph.
    await expect(row).toHaveAttribute("title", CONTENT);
    await expect(row).not.toContainText("Run one targeted standalone test");
    // A raw key or raw customType fallback must never reach the chat.
    await expect(row.locator(".timeline-item__custom-type")).toHaveCount(0);
    await expect(row).not.toContainText("pi-gui.completion-gate");
    await expect(row).not.toContainText("completionGate.label");
    await expect(row).not.toContainText("completionGate.summary");
    await page.screenshot({ path: test.info().outputPath("completion-gate.png") });
  } finally {
    await second.close();
  }
});
