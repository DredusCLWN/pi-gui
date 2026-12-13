import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { chooseAgentPermissionMode } from "../helpers/host-command-approval";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";

/**
 * Self-learning status above the composer: purple, pulsing book, only while something real
 * happens. Run 1 records a lesson (a failed command, then a working variant) and must show
 * "recording"; run 2 matches a seeded project note and must show "applying".
 */
test("the composer shows a purple micro-skill status while learning", async () => {
  test.setTimeout(180_000);
  let replies = 0;
  const server = await startScriptedOpenAiServer(() => {
    replies += 1;
    if (replies === 1) return { tool: "bash", args: { command: "exit 1" } };
    if (replies === 2) return { tool: "bash", args: { command: "exit 0" } };
    if (replies === 3) return { text: "Готово." };
    return { text: "Принято." };
  });

  const profile = await makeUserDataDir();
  const agentDir = join(profile, "agent");
  const workspace = await makeWorkspace("micro-skill-status");
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "ui-test": {
          api: "openai-completions",
          baseUrl: server.baseUrl,
          apiKey: "local",
          models: [{ id: "scripted", contextWindow: 32768, maxTokens: 4096 }],
        },
      },
    }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "ui-test",
      defaultModel: "scripted",
      packages: [],
      cacheWarming: "off",
      compaction: { enabled: false },
    }),
  );

  await mkdir(join(workspace, ".pi"), { recursive: true });
  await writeFile(
    join(workspace, ".pi", "project-notes.json"),
    JSON.stringify({
      version: 1,
      notes: [
        {
          id: "needle-note",
          text: "needle-token reminder: the cache probe lives here",
          tags: ["test"],
          checkedAt: "2026-12-13T10:00:00.000Z",
          source: { kind: "user", id: "user", excerpt: "user" },
        },
      ],
    }),
  );

  const app = await launchDesktop(profile, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    envOverrides: { PI_GUI_LOCAL_ONLY: "1" },
    testMode: "foreground",
  });
  try {
    const page = await app.firstWindow();
    await createNamedThread(page, "Micro-skill status");
    await chooseAgentPermissionMode(page, "Approve for me");
    await page.evaluate(() => localStorage.setItem("pi-gui:locale", "ru"));
    await page.reload();
    await page.getByTestId("composer").waitFor();

    const status = page.getByTestId("micro-skill-status");
    const composer = page.getByTestId("composer");
    await composer.fill("Проверь команду");
    await composer.press("Enter");

    await expect(status).toHaveAttribute("data-visible", "true", { timeout: 60_000 });
    await expect(status).toHaveAttribute("data-phase", "recording");
    await expect(status).toContainText("Записывает микроскилл");
    await page.screenshot({ path: "test-results/micro-skill-recording.png" });

    await expect(page.locator(".timeline-item--assistant .message__content").last()).toContainText(
      "Готово",
      { timeout: 60_000 },
    );
    await expect(status).toHaveAttribute("data-visible", "false", { timeout: 15_000 });

    await composer.fill("Напомни про needle-token");
    await composer.press("Enter");
    await expect(status).toHaveAttribute("data-visible", "true", { timeout: 60_000 });
    await expect(status).toHaveAttribute("data-phase", "applying");
    await expect(status).toContainText("Подсказывает микроскилл");
    await page.screenshot({ path: "test-results/micro-skill-applying.png" });
    await expect(page.locator(".timeline-item--assistant .message__content").last()).toContainText(
      "Принято",
      { timeout: 60_000 },
    );
  } finally {
    await app.close();
    await server.close();
  }
});
