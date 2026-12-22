import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  emitTestSessionEvent,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
  rejectDeferredComposerSuggestion,
  resolveDeferredComposerSuggestion,
  setDeferredComposerSuggestionMode,
  waitForDeferredComposerSuggestionRequest,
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

test("composer shows one contextual next-step ghost after a completed turn and clears it on the next run", async () => {
  test.setTimeout(60_000);
  const workspacePath = await makeWorkspace("composer-contextual-suggestion");
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Contextual suggestions");
    await setDeferredComposerSuggestionMode(harness);
    const state = await getDesktopState(window);
    const workspace = state.workspaces.find((entry) => entry.id === state.selectedWorkspaceId);
    const session = workspace?.sessions.find((entry) => entry.id === state.selectedSessionId);
    if (!workspace || !session) throw new Error("Expected a selected session");
    const sessionRef = { workspaceId: workspace.id, sessionId: session.id };
    const workspaceRef = {
      workspaceId: workspace.id,
      path: workspace.path,
      displayName: workspace.name,
    };
    const now = new Date().toISOString();
    const composer = window.getByTestId("composer");
    const ghost = window.getByTestId("composer-suggestion");
    const ghostTail = window.getByTestId("composer-suggestion-tail");

    await emitTestSessionEvent(harness, {
      type: "transcriptItemAppended",
      sessionRef,
      timestamp: now,
      item: {
        kind: "message",
        id: "user-context-1",
        role: "user",
        text: "Исправь падающий тест",
        createdAt: now,
      },
    });
    await emitTestSessionEvent(harness, {
      type: "sessionUpdated",
      sessionRef,
      timestamp: now,
      runId: "context-run-1",
      snapshot: {
        ref: sessionRef,
        workspace: workspaceRef,
        title: session.title,
        status: "running",
        updatedAt: now,
        runningRunId: "context-run-1",
        config: { provider: "test-provider", modelId: "test-model" },
      },
    });
    await emitTestSessionEvent(harness, {
      type: "assistantDelta",
      sessionRef,
      timestamp: now,
      runId: "context-run-1",
      text: "Нашёл причину в разборе аргументов.",
    });
    await emitTestSessionEvent(harness, {
      type: "runCompleted",
      sessionRef,
      timestamp: now,
      runId: "context-run-1",
      snapshot: {
        ref: sessionRef,
        workspace: workspaceRef,
        title: session.title,
        status: "idle",
        updatedAt: now,
        lastRunOutcome: "completed",
        config: { provider: "test-provider", modelId: "test-model" },
      },
    });

    const request = await waitForDeferredComposerSuggestionRequest(harness);
    expect(request.model).toEqual({ provider: "test-provider", modelId: "test-model" });
    expect(request.language).toBe("ru");
    expect(request.contextLength).toBeGreaterThan(0);
    expect(request.contextLength).toBeLessThanOrEqual(1600);
    await resolveDeferredComposerSuggestion(harness, "Запусти проверки и покажи результат");
    await expect(ghostTail).toHaveText("Запусти проверки и покажи результат");
    await expect(composer).toHaveValue("");

    await composer.press("Tab");
    await expect(composer).toHaveValue("Запусти проверки и покажи результат");
    await expect(ghost).toHaveCount(0);

    await composer.fill("");
    await expect(ghostTail).toHaveText("Запусти проверки и покажи результат");
    await emitTestSessionEvent(harness, {
      type: "sessionUpdated",
      sessionRef,
      timestamp: new Date().toISOString(),
      runId: "context-run-2",
      snapshot: {
        ref: sessionRef,
        workspace: workspaceRef,
        title: session.title,
        status: "running",
        updatedAt: new Date().toISOString(),
        runningRunId: "context-run-2",
        config: { provider: "test-provider", modelId: "test-model" },
      },
    });
    await expect(ghostTail).not.toHaveText("Запусти проверки и покажи результат");
    await expect(ghost).toBeVisible();

    await emitTestSessionEvent(harness, {
      type: "runFailed",
      sessionRef,
      timestamp: new Date().toISOString(),
      runId: "context-run-2",
      error: { message: "Provider unavailable" },
    });
    const failedRequest = await waitForDeferredComposerSuggestionRequest(harness);
    expect(failedRequest.model).toEqual({ provider: "test-provider", modelId: "test-model" });
    await rejectDeferredComposerSuggestion(harness);
    await expect(ghost).toBeVisible();
    await expect(ghostTail).not.toHaveText("Запусти проверки и покажи результат");
  } finally {
    await harness.close();
  }
});

test("composer skips model hints for drafts, stopped turns and failed turns without a reply", async () => {
  test.setTimeout(60_000);
  const workspacePath = await makeWorkspace("composer-contextual-skip");
  const harness = await launchDesktop(await makeUserDataDir(), {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await waitForWorkspaceByPath(window, workspacePath);
    await createNamedThread(window, "Skipped hints");
    await setDeferredComposerSuggestionMode(harness);
    const state = await getDesktopState(window);
    const workspace = state.workspaces.find((entry) => entry.id === state.selectedWorkspaceId);
    const session = workspace?.sessions.find((entry) => entry.id === state.selectedSessionId);
    if (!workspace || !session) throw new Error("Expected a selected session");
    const sessionRef = { workspaceId: workspace.id, sessionId: session.id };
    const workspaceRef = {
      workspaceId: workspace.id,
      path: workspace.path,
      displayName: workspace.name,
    };
    const config = { provider: "test-provider", modelId: "test-model" };
    const now = new Date().toISOString();
    const composer = window.getByTestId("composer");
    const emitRunning = async (runId: string) => {
      await emitTestSessionEvent(harness, {
        type: "sessionUpdated",
        sessionRef,
        timestamp: new Date().toISOString(),
        runId,
        snapshot: {
          ref: sessionRef,
          workspace: workspaceRef,
          title: session.title,
          status: "running",
          updatedAt: new Date().toISOString(),
          runningRunId: runId,
          config,
        },
      });
    };
    const emitCompleted = async (runId: string, outcome: "completed" | "stopped") => {
      await emitTestSessionEvent(harness, {
        type: "runCompleted",
        sessionRef,
        timestamp: new Date().toISOString(),
        runId,
        snapshot: {
          ref: sessionRef,
          workspace: workspaceRef,
          title: session.title,
          status: "idle",
          updatedAt: new Date().toISOString(),
          lastRunOutcome: outcome,
          config,
        },
      });
    };

    await composer.fill("черновик");
    await expect.poll(async () => (await getDesktopState(window)).composerDraft).toBe("черновик");
    await emitTestSessionEvent(harness, {
      type: "transcriptItemAppended",
      sessionRef,
      timestamp: now,
      item: {
        kind: "message",
        id: "skip-user-1",
        role: "user",
        text: "Исправь сборку",
        createdAt: now,
      },
    });
    await emitRunning("skip-run-1");
    await emitTestSessionEvent(harness, {
      type: "assistantDelta",
      sessionRef,
      timestamp: now,
      runId: "skip-run-1",
      text: "Сборка исправлена.",
    });
    await emitCompleted("skip-run-1", "completed");
    await expect(waitForDeferredComposerSuggestionRequest(harness, 1500)).rejects.toThrow();

    await composer.fill("");
    await expect.poll(async () => (await getDesktopState(window)).composerDraft).toBe("");
    await emitRunning("skip-run-2");
    await emitCompleted("skip-run-2", "stopped");
    await expect(waitForDeferredComposerSuggestionRequest(harness, 1500)).rejects.toThrow();

    await emitTestSessionEvent(harness, {
      type: "transcriptItemAppended",
      sessionRef,
      timestamp: now,
      item: {
        kind: "message",
        id: "skip-user-2",
        role: "user",
        text: "Повтори сборку",
        createdAt: now,
      },
    });
    await emitRunning("skip-run-3");
    await emitTestSessionEvent(harness, {
      type: "runFailed",
      sessionRef,
      timestamp: new Date().toISOString(),
      runId: "skip-run-3",
      error: { message: "Provider unavailable" },
    });
    await expect(waitForDeferredComposerSuggestionRequest(harness, 1500)).rejects.toThrow();
    await expect(window.getByTestId("composer-suggestion")).toBeVisible();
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
