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
const REVIEW_CONTENT =
  "src/app.ts was not revised after its review note. Update the file or explain the gap.";
const LEDGER_CONTENT =
  "Unresolved failed check: `pnpm check`. Rerun it successfully or name it as a blocker in the final report.";
const STOPPED_CONTENT = "Run stopped at a task checkpoint: the same failing edit repeated.";

test("pi-gui gate and guard notes render as quiet localized status lines, not raw i18n keys", async () => {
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
  manager.appendCustomMessageEntry("pi-gui.review-gate", REVIEW_CONTENT, true);
  manager.appendCustomMessageEntry("pi-gui.verification-ledger", LEDGER_CONTENT, true);
  manager.appendCustomMessageEntry("pi-gui.run-stopped", STOPPED_CONTENT, true);

  const second = await launchDesktop(profile, { testMode: "background" });
  try {
    const page = await second.firstWindow();
    await waitForWorkspaceByPath(page, workspace);
    await waitForSelectedSessionReady(page, target);

    const rows = page.getByTestId("timeline-custom-message");
    await expect(rows).toHaveCount(4);
    const cases = [
      {
        type: "pi-gui.completion-gate",
        label: "Checking requirements",
        tone: "working",
        title: CONTENT,
        body: "Run one targeted standalone test",
        key: "completionGate.label",
      },
      {
        type: "pi-gui.review-gate",
        label: "Reviewing changes",
        tone: "working",
        title: REVIEW_CONTENT,
        body: "was not revised after its review note",
        key: "reviewGate.label",
      },
      {
        type: "pi-gui.verification-ledger",
        label: "Failed check needs attention",
        tone: "warning",
        title: LEDGER_CONTENT,
        body: "Unresolved failed check",
        key: "verificationLedger.label",
      },
      {
        type: "pi-gui.run-stopped",
        label: "Stopped at a task checkpoint",
        tone: "warning",
        title: STOPPED_CONTENT,
        body: "Run stopped at a task checkpoint",
        key: "runStopped.label",
      },
    ] as const;
    for (const [index, entry] of cases.entries()) {
      const row = rows.nth(index);
      await expect(row).toHaveAttribute("data-custom-type", entry.type);
      await expect(row).toHaveClass(/timeline-item--status-line/);
      await expect(row).toHaveClass(new RegExp(`timeline-item--status-line-${entry.tone}`));
      // One quiet status line, like the working/turn markers: no chip, card, or details toggle.
      const line = row.locator(
        `.timeline-activity--status-line-${entry.tone} .timeline-activity__label`,
      );
      await expect(line).toHaveText(entry.label);
      await expect(row.locator(".timeline-item__goal-continuation-chip")).toHaveCount(0);
      await expect(row.locator(".timeline-item__goal-continuation-details")).toHaveCount(0);
      // The service text stays on the title tooltip, never as a chat paragraph.
      await expect(row).toHaveAttribute("title", entry.title);
      await expect(row).not.toContainText(entry.body);
      // A raw key or raw customType fallback must never reach the chat.
      await expect(row.locator(".timeline-item__custom-type")).toHaveCount(0);
      await expect(row).not.toContainText(entry.type);
      await expect(row).not.toContainText(entry.key);
    }
    await page.screenshot({ path: test.info().outputPath("completion-gate.png") });
  } finally {
    await second.close();
  }
});
