import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildReviewPrompt, reviewDelegateExtension } from "../dist/review-delegate.js";

type Tool = {
  name: string;
  exposure?: string;
  defaultActive?: boolean;
  execute: (
    id: string,
    input: unknown,
  ) => Promise<{ content: [{ type: "text"; text: string }]; details?: Record<string, unknown> }>;
};

function makePi() {
  const tools: Tool[] = [];
  return {
    tools,
    pi: {
      registerTool(tool: Tool) {
        tools.push(tool);
      },
      on() {},
      getFlag: () => undefined,
    },
  };
}

function gitWorkspace() {
  const root = mkdtempSync(join(tmpdir(), "pigui-review-diff-"));
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git(["init", "-q", "-b", "main"]);
  git(["config", "user.email", "eval@example.invalid"]);
  git(["config", "user.name", "eval"]);
  writeFileSync(join(root, "app.js"), "export const value = 1;\n");
  git(["add", "."]);
  git(["commit", "-q", "-m", "base"]);
  writeFileSync(join(root, "app.js"), "export const value = 2;\n");
  return { root, git };
}

await test("review_diff is deferred, only on explicit call, read-only and returns findings to the parent", async () => {
  const { root, git } = gitWorkspace();
  try {
    const prompts: string[] = [];
    const { pi, tools } = makePi();
    await reviewDelegateExtension({
      root,
      createReviewerRuntime: async () => ({
        session: {
          prompt: async (text: string) => {
            prompts.push(text);
          },
          abort: async () => {},
          sessionManager: {
            getBranch: () => [
              {
                type: "message",
                message: {
                  role: "assistant",
                  content: [{ type: "text", text: "- app.js:1 value is hard-coded (finding)" }],
                },
              },
            ],
          },
        },
        dispose: async () => {},
      }),
    })(pi as never);

    const tool = tools.find((candidate) => candidate.name === "review_diff");
    assert.ok(tool, "review_diff is registered");
    assert.equal(tool.exposure, "deferred", "not always active");
    assert.equal(tool.defaultActive, false, "never runs on its own");

    const before = git(["status", "--porcelain"]);
    const result = await tool.execute("review-1", {
      goal: "Use a computed value",
      criteria: ["value derives from input"],
    });
    assert.match(result.content[0].text, /app\.js:1.*finding/);
    assert.equal(prompts.length, 1, "one fresh review session");
    assert.match(prompts[0]!, /## Diff/);
    assert.match(prompts[0]!, /value = 2/);
    assert.match(prompts[0]!, /value derives from input/);
    assert.match(prompts[0]!, /Do not edit files/);
    // Read-only: the workspace is untouched by the review.
    assert.equal(git(["status", "--porcelain"]), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("review_diff on a clean tree does not spawn a reviewer", async () => {
  const { root, git } = gitWorkspace();
  try {
    git(["checkout", "--", "app.js"]);
    let created = 0;
    const { pi, tools } = makePi();
    await reviewDelegateExtension({
      root,
      createReviewerRuntime: async () => {
        created += 1;
        throw new Error("must not start on an empty diff");
      },
    })(pi as never);
    const result = await tools[0]!.execute("review-2", {});
    assert.equal(created, 0);
    assert.match(result.content[0].text, /No uncommitted diff/);
    assert.equal(result.details?.reviewed, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

await test("review prompt is bounded and carries goal, criteria and changed files", () => {
  const prompt = buildReviewPrompt({
    goal: "Fix the cart total",
    criteria: ["discount applied once"],
    changedFiles: ["src/cart.js"],
    diff: "x".repeat(30_000),
  });
  assert.ok(prompt.length < 14_000);
  assert.match(prompt, /Fix the cart total/);
  assert.match(prompt, /discount applied once/);
  assert.match(prompt, /src\/cart\.js/);
  assert.match(prompt, /\[diff truncated\]/);
});

await test("review_diff also shows untracked new files to the reviewer", async () => {
  const { root } = gitWorkspace();
  const untrackedPath = join(root, "new-file.js");
  try {
    writeFileSync(untrackedPath, "export const fresh = true;\n");
    const prompts: string[] = [];
    const { pi, tools } = makePi();
    await reviewDelegateExtension({
      root,
      createReviewerRuntime: async () => ({
        session: {
          prompt: async (text: string) => {
            prompts.push(text);
          },
          sessionManager: {
            getBranch: () => [
              {
                type: "message",
                message: {
                  role: "assistant",
                  content: [{ type: "text", text: "- new-file.js:1 new untracked file" }],
                },
              },
            ],
          },
        },
        dispose: async () => {},
      }),
    })(pi as never);
    // The file is untracked: `git diff HEAD` alone would not show it.
    assert.equal(existsSync(untrackedPath), true, "untracked file exists before review");
    const result = await tools
      .find((tool) => tool.name === "review_diff")!
      .execute("review-3", {
        goal: "check the new file",
      });
    assert.equal(prompts.length, 1);
    assert.match(prompts[0]!, /new-file\.js/);
    assert.match(prompts[0]!, /\+\+\+ new file: new-file\.js/);
    assert.match(prompts[0]!, /fresh = true/);
    assert.equal(result.details?.reviewed, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  assert.equal(
    existsSync(untrackedPath),
    false,
    "temporary untracked file is removed after the test",
  );
  assert.equal(existsSync(root), false, "temporary workspace is removed after the test");
});
