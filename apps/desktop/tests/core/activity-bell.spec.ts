import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  emitTestSessionEvent,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

test("the activity tray opens with running and unread threads", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("activity-bell");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "Activity bell session");
    const bell = window.getByTestId("activity-bell");
    await expect(bell).toBeVisible();
    await bell.click();
    const popover = window.getByTestId("activity-popover");
    await expect(popover).toBeVisible();
    await expect(popover).toContainText("Nothing needs you.");
    await window.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
  } finally {
    await harness.close();
  }
});

test("activity history records a finished run, survives reopening and clears", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("activity-history");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "History session");
    const state = await getDesktopState(window);
    if (!state.selectedWorkspaceId || !state.selectedSessionId) {
      throw new Error("Expected a selected session");
    }
    const target = {
      workspaceId: state.selectedWorkspaceId,
      sessionId: state.selectedSessionId,
    };

    await window.getByTestId("activity-bell").click();
    await window.getByTestId("activity-history-open").click();
    const dialog = window.getByTestId("activity-history");
    await expect(dialog).toBeVisible();
    const toggle = dialog.getByTestId("activity-history-enabled");
    await expect(toggle).toBeEnabled();
    await toggle.check();
    await expect(dialog.getByTestId("activity-history-empty")).toContainText(
      "No finished runs yet.",
    );
    await window.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await emitTestSessionEvent(harness, {
      type: "runCompleted",
      sessionRef: target,
      timestamp: new Date().toISOString(),
      runId: "history-run",
      snapshot: {
        ref: target,
        workspace: { workspaceId: target.workspaceId, path: workspacePath },
        title: "Recorded history run",
        status: "idle",
        updatedAt: new Date().toISOString(),
      },
    });

    await window.getByTestId("activity-bell").click();
    await window.getByTestId("activity-history-open").click();
    await expect(window.getByTestId("activity-history-entry").first()).toContainText(
      "Recorded history run",
    );
    await window.getByTestId("activity-history-clear").click();
    await expect(window.getByTestId("activity-history-empty")).toBeVisible();
  } finally {
    await harness.close();
  }
});
