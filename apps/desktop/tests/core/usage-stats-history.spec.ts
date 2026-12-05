import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { translatorFor } from "../../src/i18n/translate";
import {
  desktopShortcut,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";

const en = translatorFor("en");

/** A saved chat outside this app run that spent 2,000,000 tokens two days ago. */
async function seedSavedChat(agentDir: string) {
  const dir = join(agentDir, "sessions", "--saved-project--");
  await mkdir(dir, { recursive: true });
  const path = join(dir, "2026-01-01T00-00-00-000Z_saved-chat.jsonl");
  const day = new Date();
  day.setDate(day.getDate() - 2);
  day.setHours(12, 0, 0, 0);
  const replies = [1_000_000, 600_000, 400_000].map((input, index) => ({
    type: "message",
    id: `m${index}`,
    parentId: null,
    timestamp: new Date(day.getTime() + index).toISOString(),
    message: {
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      api: "openai-completions",
      provider: "fixture",
      model: "fixture-model",
      usage: { input, output: 0, cacheRead: 0, cacheWrite: 0 },
    },
  }));
  const header = {
    type: "session",
    version: 3,
    id: "saved-chat",
    timestamp: day.toISOString(),
    cwd: "D:\\saved",
  };
  await writeFile(path, [header, ...replies].map((line) => JSON.stringify(line)).join("\n") + "\n");
  return path;
}

const surface = (window: Page) => window.getByTestId("settings-surface");

async function openUsagePage(window: Page) {
  await window.keyboard.press(desktopShortcut(","));
  await expect(surface(window)).toBeVisible();
  await surface(window)
    .getByRole("button", { name: en("settings.nav.usage") })
    .click();
  await expect(
    surface(window).getByRole("heading", { name: en("settings.nav.usage") }),
  ).toBeVisible();
  return surface(window);
}

test("usage statistics show the history of saved chats and keep it after a chat is deleted", async () => {
  test.setTimeout(90_000);
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("usage-stats-history");
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  const savedChat = await seedSavedChat(agentDir);
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
  });
  try {
    const window = await harness.firstWindow();
    const total = () => surface(window).getByLabel(`${en("usage.card.total")}: 2.0M`);
    let view = await openUsagePage(window);
    await expect(total()).toBeVisible();
    await expect(view.getByText("fixture-model")).toBeVisible();
    await expect(view.getByText(en("usage.empty"))).toBeHidden();
    await window.screenshot({ path: test.info().outputPath("usage-stats-history.png") });

    // Deleting the chat removes its file; the usage it caused must stay.
    await rm(savedChat);
    await window.reload();
    view = await openUsagePage(window);
    await expect(total()).toBeVisible();
    await expect(view.getByText("fixture-model")).toBeVisible();
  } finally {
    await harness.close();
  }
});
