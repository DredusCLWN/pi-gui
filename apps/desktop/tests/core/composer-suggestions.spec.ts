import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
  waitForWorkspaceByPath,
} from "../helpers/electron-app";

test("composer ghost suggestion wraps without clipping in a narrow window", async () => {
  test.setTimeout(60_000);
  const workspacePath = await makeWorkspace("composer-suggestions-narrow");
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Narrow suggestions");
    await harness.electronApp.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!;
      window.setContentSize(560, 700);
      window.webContents.setZoomFactor(2);
    });
    await expect.poll(() => window.evaluate(() => globalThis.innerWidth)).toBeLessThan(400);
    const composer = window.getByTestId("composer");
    const ghost = window.getByTestId("composer-suggestion");
    await composer.fill("исправь");
    await expect(ghost).toBeVisible();
    await expect
      .poll(async () => ghost.evaluate((element) => element.getBoundingClientRect().height))
      .toBeGreaterThan(30);
    const clip = await ghost.evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    expect(clip.scrollHeight).toBeLessThanOrEqual(clip.clientHeight + 1);
  } finally {
    await harness.close();
  }
});

test("composer shows dim inline suggestions for meaningful drafts and accepts them with Tab", async ({}, testInfo) => {
  test.setTimeout(60_000);
  const workspacePath = await makeWorkspace("composer-suggestions");
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Composer suggestions");
    const composer = window.getByTestId("composer");
    const ghost = window.getByTestId("composer-suggestion");
    const ghostTail = window.getByTestId("composer-suggestion-tail");

    await expect(composer).toHaveAttribute(
      "placeholder",
      /Ask pi to inspect the repo, run a fix, or continue the current thread/,
    );
    await expect(ghost).toBeVisible();
    await expect(ghostTail).toHaveText(
      "Review the changes, run the relevant checks, and show the result",
    );
    await expect(composer).toHaveValue("");
    expect(
      await composer.evaluate((element) => getComputedStyle(element, "::placeholder").color),
    ).toBe("rgba(0, 0, 0, 0)");
    await composer.press("Tab");
    await expect(composer).toHaveValue(
      "Review the changes, run the relevant checks, and show the result",
    );
    await expect(ghost).toHaveCount(0);
    await composer.fill("");
    await expect(ghost).toBeVisible();

    await composer.fill(
      "я начинай вводить текст и у меня они не появляются вообще. ни при вводе ни при пустом сообщении",
    );
    await expect(ghostTail).toContainText("исправь причину и добавь проверку");

    await composer.fill("привет мир");
    await expect(ghost).toHaveCount(0);

    await composer.fill("исп");
    await expect(ghost).toBeVisible();
    await expect(ghost).toHaveAttribute("aria-hidden", "true");
    await expect(ghostTail).toHaveText("равь ошибку и добавь проверку, которая её ловит");
    await expect(composer).toHaveValue("исп");
    const ghostStyle = await ghost.evaluate((element) => {
      const tail = element.querySelector<HTMLElement>(".composer__ghost-tail")!;
      const typed = element.querySelector<HTMLElement>(".composer__ghost-typed")!;
      const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="composer"]')!;
      return {
        pointerEvents: getComputedStyle(element).pointerEvents,
        typedColor: getComputedStyle(typed).color,
        tailColor: getComputedStyle(tail).color,
        inputColor: getComputedStyle(textarea).color,
        tailOpacity: Number(getComputedStyle(tail).opacity),
      };
    });
    expect(ghostStyle.pointerEvents).toBe("none");
    expect(ghostStyle.typedColor).toBe("rgba(0, 0, 0, 0)");
    expect(ghostStyle.tailColor).not.toBe(ghostStyle.inputColor);
    expect(ghostStyle.tailOpacity).toBeLessThan(1);
    await window.screenshot({ path: testInfo.outputPath("composer-suggestion.png") });

    await composer.press("Tab");
    await expect(composer).toHaveValue("исправь ошибку и добавь проверку, которая её ловит");
    await expect(ghost).toHaveCount(0);

    await composer.fill("исправь");
    await expect(ghost).toBeVisible();
    await composer.press("Escape");
    await expect(ghost).toHaveCount(0);
    await expect(composer).toHaveValue("исправь");

    await composer.fill("исправь ошибку");
    await expect(ghost).toBeVisible();
    await composer.press("Home");
    await expect(ghost).toHaveCount(0);

    await composer.fill("/stat");
    await expect(window.getByTestId("slash-menu")).toBeVisible();
    await expect(ghost).toHaveCount(0);

    await openNewThread(window);
    const newThreadComposer = window.getByTestId("new-thread-composer");
    const newThreadGhost = window.getByTestId("new-thread-composer-suggestion");
    await expect(newThreadComposer).toHaveAttribute(
      "placeholder",
      "Ask pi anything, use / for commands and skills",
    );
    await newThreadComposer.fill("добавь");
    await expect(newThreadGhost).toBeVisible();
    await newThreadComposer.press("Tab");
    await expect(newThreadComposer).toHaveValue("добавь тест на этот сценарий и прогони проверки");
    await expect(newThreadGhost).toHaveCount(0);
  } finally {
    await harness.close();
  }
});
