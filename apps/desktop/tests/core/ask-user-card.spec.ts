import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  createNamedThread,
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  seedAgentDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";
import { chooseAgentPermissionMode } from "../helpers/host-command-approval";

test("question cards are asked one at a time and send the answer as the next user message", async () => {
  test.setTimeout(120_000);
  const longOption =
    "Длинная таска = много критериев в чек-листе (как UI справится со списком из 20+ пунктов)";
  const longQuestion =
    'Уточни, что значит "длинная таска" и что за "recovery" ты имеешь в виду, и выбери вариант ниже';
  const secondQuestion = "Второй вопрос про экспорт ассетов?";
  expect(longOption.length).toBeGreaterThan(80);
  expect(longQuestion.length).toBeGreaterThan(80);
  let step = 0;
  const server = await startScriptedOpenAiServer(() => {
    step++;
    switch (step) {
      case 1:
        return {
          tool: "ask_user",
          args: { question: longQuestion, options: [longOption, "No"] },
        };
      case 2:
        // A second question in the same run must not stack another card.
        return {
          tool: "ask_user",
          args: { question: secondQuestion, options: ["Second A", "Second B"] },
        };
      case 3:
        return { text: "WAITING FOR ANSWER" };
      case 4:
        return {
          tool: "ask_user",
          args: { question: secondQuestion, options: ["Second A", "Second B"] },
        };
      default:
        return { text: "SECOND ASKED" };
    }
  });
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  const workspacePath = await makeWorkspace("ask-user-card");
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "lmstudio",
      defaultModel: "scripted",
      enabledModels: ["lmstudio/scripted"],
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        lmstudio: {
          baseUrl: server.baseUrl,
          api: "openai-completions",
          apiKey: "unused",
          models: [{ id: "scripted", contextWindow: 32768, maxTokens: 4096 }],
        },
      },
    }),
  );
  const run = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspacePath],
    scrubProviderEnv: true,
    envOverrides: { PI_GUI_LOCAL_ONLY: "1" },
    testMode: "foreground",
  });
  try {
    const window = await run.firstWindow();
    await createNamedThread(window, "Ask user card");
    await chooseAgentPermissionMode(window, "Full access");
    const composer = window.getByTestId("composer");
    await composer.fill("Ask me whether to deploy.");
    await composer.press("Enter");

    const card = window.getByTestId("extension-card");
    await expect(card).toContainText("длинная таска");
    // Two ask_user calls in one run still show exactly one question.
    await expect(card).toHaveCount(1);
    await expect(window.getByTestId("transcript")).not.toContainText(secondQuestion);
    await expect(window.getByText("WAITING FOR ANSWER")).toBeVisible();

    await card.getByRole("button", { name: longOption }).click();
    await expect(
      window.locator(".timeline-item--user", { hasText: "много критериев" }),
    ).toBeVisible();
    // The answered card makes way for the next question, so only one is interactive at a time.
    await expect(card).toContainText(secondQuestion);
    await expect(card).toHaveCount(1);
    await expect(window.getByText("SECOND ASKED")).toBeVisible();
  } finally {
    await run.close();
  }
});
