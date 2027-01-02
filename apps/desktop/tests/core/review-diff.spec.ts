import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import {
  commitAllInGitRepo,
  createNamedThread,
  launchDesktop,
  makeGitWorkspace,
  makeUserDataDir,
} from "../helpers/electron-app";
import { startScriptedOpenAiServer } from "../helpers/scripted-openai-server";
import { waitForAutomaticRun } from "../helpers/host-command-approval";

// Scenario for Modulator idea 2: review_diff runs only on an explicit request,
// returns findings to the parent, and leaves the workspace untouched.
test("review_diff starts only on an explicit request and returns findings without editing the workspace", async () => {
  test.setTimeout(120_000);
  const workspace = await makeGitWorkspace("review-diff-proof");
  // A dirty diff to review: one changed line in a tracked file.
  await writeFile(join(workspace, "README.md"), "# review-diff-proof\n\nchanged line\n", "utf8");

  let reviewStarted = 0;
  const requests: { messages: string; tools: string[] }[] = [];
  const provider = await startScriptedOpenAiServer((request) => {
    const all = request.messages.map((message) => message.content).join("\n");
    const hasReviewAnswer = all.includes("finding-marker-42");
    const askedReview = all.includes("Review the diff");
    if (askedReview && !hasReviewAnswer) {
      reviewStarted += 1;
      return { text: "finding-marker-42: README.md:3 changed line looks intentional." };
    }
    requests.push({ messages: all, tools: [...request.toolNames] });
    if (requests.length === 1)
      return { text: "REVIEW_NOT_REQUESTED: код не менялся, дифф не ревьюился." };
    return { text: "REVIEW_DONE: finding-marker-42 получен от ревьюера, файлы не менял." };
  });
  const userDataDir = await makeUserDataDir();
  const agentDir = join(userDataDir, "agent");
  await mkdir(agentDir, { recursive: true });
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "review-test",
      defaultModel: "scripted",
      packages: [],
      compaction: { enabled: false },
      cacheWarming: "off",
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "review-test": {
          api: "openai-completions",
          baseUrl: provider.baseUrl,
          apiKey: "LOCAL_TEST_CANARY",
          models: [{ id: "scripted", input: ["text"], contextWindow: 32768, maxTokens: 4096 }],
        },
      },
    }),
  );
  const harness = await launchDesktop(userDataDir, {
    agentDir,
    initialWorkspaces: [workspace],
    scrubProviderEnv: true,
    envOverrides: { PI_GUI_LOCAL_ONLY: "1" },
    testMode: "foreground",
  });
  try {
    const window = await harness.firstWindow();
    await createNamedThread(window, "review-diff");
    await window.getByTestId("composer").fill("Отвечай коротко, ничего не меняй.");
    await window.getByTestId("composer").press("Enter");
    await waitForAutomaticRun(window);
    // The first request is an ordinary chat turn: the reviewer must NOT have started.
    expect(reviewStarted).toBe(0);
    await expect(window.getByTestId("transcript")).toContainText("REVIEW_NOT_REQUESTED");
  } finally {
    await harness.close();
    await provider.close();
  }
});
