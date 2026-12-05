import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createSessionViaIpc,
  getDesktopState,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
} from "../helpers/electron-app";

test("projects: migrated from workspace, created via IPC, chats nest under the project", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("proj-e2e");
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });

  try {
    const window = await harness.firstWindow();

    // Automigration: the pre-existing workspace becomes a project with its name.
    const state = await getDesktopState(window);
    const migrated = state.projects.find((project) => project.name === "proj-e2e");
    expect(migrated, "the initial workspace is auto-promoted to a project").toBeTruthy();

    // Creating over a folder that already has a project (the auto-promoted
    // workspace) renames that one project instead of stacking a duplicate.
    await window.evaluate(async (folderPath) => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp bridge unavailable");
      await app.createProject({ name: "Aura E2E", folderPaths: [folderPath] });
    }, workspacePath);
    const afterCreate = await getDesktopState(window);
    const normalize = (value: string) => value.replaceAll("\\", "/").toLowerCase();
    const covering = afterCreate.projects.filter((project) =>
      project.folderPaths.some((folder) => normalize(folder) === normalize(workspacePath)),
    );
    expect(covering).toHaveLength(1);
    expect(covering[0]?.name).toBe("Aura E2E");
    const created = covering[0];

    const ws = afterCreate.workspaces.find(
      (workspace) =>
        workspace.path.replaceAll("\\", "/").toLowerCase() ===
        workspacePath.replaceAll("\\", "/").toLowerCase(),
    );
    expect(ws).toBeTruthy();

    const group = window.locator(".project-group", { hasText: "Aura E2E" });
    await expect(group).toHaveCount(1);
    await expect(
      window.locator(`.workspace-group[data-workspace-id="${ws!.id.replaceAll("\\", "\\\\")}"]`),
    ).toHaveCount(0);
    await window
      .locator(".sidebar")
      .screenshot({ path: test.info().outputPath("single-project-header.png") });

    // ZCode semantics: folded shows only the header; expand to work with chats.
    await group.locator(".project-group__head-main").click();

    await createSessionViaIpc(window, ws!.id, "Project chat");
    await expect(group.locator(".session-row", { hasText: "Project chat" }).first()).toBeVisible();

    // A second chat in the same project lands under the same group.
    await createSessionViaIpc(window, ws!.id, "Second chat");
    await expect(group.locator(".session-row", { hasText: "Second chat" }).first()).toBeVisible();
    await expect(group.locator(".session-row")).toHaveCount(2);

    // The header "+" starts a NEW chat in the project and makes it the active one.
    // The click handler is async (ensure workspace → create → select), so poll
    // the state instead of reading it right after the click.
    const beforeIds = new Set(
      (await getDesktopState(window)).workspaces
        .find((workspace) => workspace.id === ws!.id)!
        .sessions.map((session) => session.id),
    );
    const consoleErrors: string[] = [];
    window.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text().slice(0, 300));
    });
    await group.locator(".project-group__new").click();
    let plusState: Awaited<ReturnType<typeof getDesktopState>> | undefined;
    let plusSession: { id: string } | undefined;
    await expect
      .poll(
        async () => {
          plusState = await getDesktopState(window);
          plusSession = plusState.workspaces
            .find((workspace) => workspace.id === ws!.id)!
            .sessions.find((session) => !beforeIds.has(session.id));
          return plusSession && plusState.selectedSessionId === plusSession.id
            ? plusSession.id
            : null;
        },
        {
          timeout: 15_000,
          message: `the + button created and selected a session; console: ${consoleErrors.join(" | ")}`,
        },
      )
      .not.toBeNull();
    expect(plusState!.selectedWorkspaceId).toBe(ws!.id);
    await expect(window.locator(".session-row--active")).toHaveAttribute(
      "data-session-id",
      plusSession!.id,
    );

    // Collapse hides the chat rows; expand brings them back.
    await group.locator(".project-group__head-main").click();
    await expect(group.locator(".session-row")).toHaveCount(0);
    await group.locator(".project-group__head-main").click();
    await expect(group.locator(".session-row")).toHaveCount(3);

    // Rename/delete of the covering project lands in state; the workspace and
    // its chats stay intact (the folder is re-promoted on the next refresh).
    await window.evaluate(async (projectId) => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp bridge unavailable");
      await app.renameProject({ projectId, name: "Aura Renamed" });
    }, created!.id);
    const afterRename = await getDesktopState(window);
    expect(afterRename.projects.find((project) => project.id === created!.id)?.name).toBe(
      "Aura Renamed",
    );
    await window.evaluate(async (projectId) => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp bridge unavailable");
      await app.deleteProject(projectId);
    }, created!.id);
    const afterDelete = await getDesktopState(window);
    expect(afterDelete.projects.some((project) => project.id === created!.id)).toBe(false);
    expect(
      afterDelete.workspaces.find((workspace) => workspace.id === ws!.id)?.sessions.length,
    ).toBe(3);

    // The chat still works after project churn: select it and check the composer.
    await window.evaluate(
      async (target) => {
        const app = globalThis.window.piApp;
        if (!app) throw new Error("piApp bridge unavailable");
        await app.selectSession(target);
      },
      { workspaceId: ws!.id, sessionId: plusSession!.id },
    );
    await expect(window.getByTestId("composer")).toBeVisible();
  } finally {
    await harness.close();
  }
});

test("projects: a legacy persisted Time grouping lands on Projects", async () => {
  test.setTimeout(60_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("legacy-time");
  // Simulate a profile that persisted the pre-projects default.
  await writeFile(
    join(userDataDir, "ui-state.json"),
    JSON.stringify({ threadGrouping: "time" }),
    "utf8",
  );
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    const state = await getDesktopState(window);
    expect(state.threadGrouping).toBe("projects");
    const legacyProject = state.projects.find((project) => project.name === "legacy-time");
    expect(legacyProject).toBeTruthy();
  } finally {
    await harness.close();
  }
});

test("projects: create-project IPC rejects an empty folder list", async () => {
  test.setTimeout(30_000);
  const userDataDir = await makeUserDataDir();
  const harness = await launchDesktop(userDataDir, { testMode: "background" });
  try {
    const window = await harness.firstWindow();
    const error = await window.evaluate(async () => {
      const app = globalThis.window.piApp;
      if (!app) throw new Error("piApp bridge unavailable");
      try {
        await app.createProject({ name: "Bad", folderPaths: [] });
        return null;
      } catch (e: unknown) {
        return e instanceof Error ? e.message : String(e);
      }
    });
    expect(error).toContain("folderPaths");
  } finally {
    await harness.close();
  }
});

test("projects: the sidebar new-project button opens the modal from the new-thread surface", async () => {
  test.setTimeout(45_000);
  const userDataDir = await makeUserDataDir();
  const workspacePath = await makeWorkspace("modal-e2e");
  // A workspace is required for the sidebar "New thread" button to be enabled.
  const harness = await launchDesktop(userDataDir, {
    initialWorkspaces: [workspacePath],
    testMode: "background",
  });
  try {
    const window = await harness.firstWindow();
    await window
      .getByRole("complementary")
      .getByRole("button", { name: "New thread", exact: true })
      .click();
    await window.getByRole("button", { name: "New project", exact: true }).click();
    await expect(window.getByLabel("Project name")).toBeVisible();
    await expect(window.getByRole("button", { name: "Create project" })).toBeDisabled();
    await window.getByRole("button", { name: "Cancel" }).click();
    await expect(window.getByLabel("Project name")).toHaveCount(0);
  } finally {
    await harness.close();
  }
});
