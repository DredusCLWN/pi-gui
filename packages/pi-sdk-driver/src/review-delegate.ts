/**
 * review_diff (Modulator idea 2, opt-in): an isolated read-only review of the
 * current diff by a fresh subagent. Never runs automatically — only when the
 * model calls the tool on the user's explicit request. It reads `git diff`
 * plus the stated criteria/goal, returns a findings list to the parent and
 * never edits the workspace.
 */
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { runReadOnlySubagent, type ResearchDelegateOptions } from "./research-delegate.js";
import type { SubagentParentContext } from "./subagent-settings.js";

const execFileAsync = promisify(execFile);
const REVIEW_DIFF_CHARS = 12_000;
export const REVIEW_REPORT_CHARS = 4000;

/** Deterministic card for the reviewer: bounded diff + the criteria to check against. */
export function buildReviewPrompt(input: {
  readonly goal?: string;
  readonly criteria?: readonly string[];
  readonly diff: string;
  readonly changedFiles?: readonly string[];
}): string {
  const diff =
    input.diff.length > REVIEW_DIFF_CHARS
      ? `${input.diff.slice(0, REVIEW_DIFF_CHARS)}\n…[diff truncated]`
      : input.diff;
  const lines: string[] = [];
  lines.push("## Review task");
  lines.push(
    "Review the diff below with fresh eyes. Do not edit files, do not run shell commands, and do not re-run tests.",
  );
  lines.push(
    "Look for: correctness bugs the tests do not catch, missed requirements, boundary cases, broken error handling.",
  );
  lines.push(
    "Return a short findings list, each with file:line evidence. If nothing is wrong, say so plainly.",
  );
  lines.push("## Goal");
  lines.push((input.goal ?? "").trim().slice(0, 600) || "(no goal provided)");
  const criteria = (input.criteria ?? [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
  lines.push("## Criteria to check");
  if (criteria.length === 0) lines.push("- (none stated; judge against the goal and the code)");
  else for (const item of criteria) lines.push(`- ${item.slice(0, 200)}`);
  const files = (input.changedFiles ?? [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 12);
  if (files.length > 0) {
    lines.push("## Changed files");
    for (const file of files) lines.push(`- ${file.slice(0, 200)}`);
  }
  lines.push("## Diff");
  lines.push(diff.trim() || "(empty diff)");
  return lines.join("\n");
}

export interface ReviewDelegateOptions {
  readonly root: string;
  readonly createReviewerRuntime: ResearchDelegateOptions["createResearcherRuntime"];
  readonly acquireSubagentSlot?: ResearchDelegateOptions["acquireSubagentSlot"];
}

/** Reads the current worktree diff; bounded, read-only, never throws on a clean tree. */
async function readGitDiff(root: string): Promise<{ diff: string; files: string[] }> {
  try {
    const { stdout } = await execFileAsync("git", ["diff", "--no-color", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const names = await execFileAsync("git", ["diff", "--name-only", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      timeout: 20_000,
    });
    const files = names.stdout
      .split("\n")
      .map((name) => name.trim())
      .filter(Boolean);
    // New files are untracked and `git diff HEAD` does not list them; a fresh
    // implementation is exactly what a reviewer must see.
    let untracked = "";
    let untrackedFiles: string[] = [];
    try {
      const listed = await execFileAsync("git", ["ls-files", "--others", "--exclude-standard"], {
        cwd: root,
        encoding: "utf8",
        timeout: 10_000,
      });
      untrackedFiles = listed.stdout
        .split("\n")
        .map((name) => name.trim())
        .filter((name) => name && !name.includes("node_modules/"))
        .slice(0, 10);
      for (const file of untrackedFiles) {
        try {
          const content = await readFile(join(root, file), "utf8");
          untracked += `\n+++ new file: ${file}\n${content.slice(0, 2000)}\n`;
        } catch {
          untracked += `\n+++ new file: ${file} (unreadable)\n`;
        }
      }
    } catch {
      // Not a git repo or ls-files failed: keep the tracked diff only.
    }
    return {
      diff: `${stdout}${untracked}`,
      files: [...files, ...untrackedFiles],
    };
  } catch {
    return { diff: "", files: [] };
  }
}

function boundedReview(report: string): string {
  return report.length > REVIEW_REPORT_CHARS
    ? `${report.slice(0, REVIEW_REPORT_CHARS)}\n…[review truncated]`
    : report;
}

export function reviewDelegateExtension(options: ReviewDelegateOptions): ExtensionFactory {
  return (pi) => {
    pi.registerTool({
      name: "review_diff",
      label: "Review diff",
      exposure: "deferred",
      defaultActive: false,
      description:
        "Optional fresh-eyes review of the current git diff by a read-only subagent. Call only when the user explicitly asks for a review of the changes; it never edits files or runs the suite. Returns a findings list for the parent to handle.",
      parameters: {
        type: "object",
        properties: {
          goal: {
            type: "string",
            description: "Optional goal or spec the change should satisfy",
          },
          criteria: {
            type: "array",
            items: { type: "string" },
            description: "Optional acceptance criteria to check the diff against",
          },
        },
        additionalProperties: false,
      },
      async execute(_callId, input, _signal, _onUpdate, ctx) {
        const params = input as { goal?: string; criteria?: unknown };
        const { diff, files } = await readGitDiff(options.root);
        if (!diff.trim()) {
          return {
            content: [
              {
                type: "text",
                text: "No uncommitted diff to review (git diff HEAD is empty). Nothing was changed.",
              },
            ],
            details: { reviewed: false, findings: 0 },
          };
        }
        const parent: SubagentParentContext = {
          ...(ctx?.model?.provider && ctx.model.id
            ? { model: { provider: ctx.model.provider, modelId: ctx.model.id } }
            : {}),
          ...(ctx?.thinkingLevel ? { thinkingLevel: ctx.thinkingLevel } : {}),
        };
        const prompt = buildReviewPrompt({
          ...(typeof params.goal === "string" ? { goal: params.goal } : {}),
          criteria: Array.isArray(params.criteria)
            ? params.criteria.filter((item): item is string => typeof item === "string")
            : [],
          diff,
          changedFiles: files,
        });
        const report = await runReadOnlySubagent(
          {
            root: options.root,
            createResearcherRuntime: options.createReviewerRuntime,
            ...(options.acquireSubagentSlot
              ? { acquireSubagentSlot: options.acquireSubagentSlot }
              : {}),
          },
          prompt,
          parent,
        );
        return {
          content: [{ type: "text", text: boundedReview(report) }],
          details: { reviewed: true, changedFiles: files },
        };
      },
    });
  };
}
