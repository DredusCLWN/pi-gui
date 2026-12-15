import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { isLoopbackModel } from "./local-only.js";
import { messageText } from "./session-supervisor-utils.js";

/** A command whose failure is a verification result, not an exploratory miss. */
const RUNNER =
  /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?(?:test|typecheck|lint|build)\b|\btsc\b|\bplaywright\s+test\b|\bnode\s+--test\b|\bcargo\s+(?:test|check|build|clippy)\b|\bvitest\b|\bjest\b/i;

const STOP_WORDS = new Set([
  "pnpm",
  "npm",
  "yarn",
  "bun",
  "node",
  "exec",
  "run",
  "test",
  "tests",
  "build",
  "typecheck",
  "lint",
  "playwright",
  "cargo",
  "check",
  "files",
  "project",
  "verify",
  "bash",
  "powershell",
  "spec",
]);

export function isVerificationCommand(command: string): boolean {
  return RUNNER.test(command);
}

/** Distinctive words a final report would name when it admits this failure. */
export function reportTokens(key: string): string[] {
  const words = key.match(/[A-Za-z0-9_.-]{4,}/g) ?? [];
  return [...new Set(words)]
    .map((word) => word.split(".")[0] ?? word)
    .filter((word) => !STOP_WORDS.has(word.toLowerCase()))
    .slice(0, 4);
}

/** What a plain verification command runs: its runner, options and named targets. */
interface VerificationShape {
  readonly runner: string;
  readonly flags: string[];
  readonly targets: string[];
}

/** Undefined for a compound command: its working directory and exit status are not ours to read. */
function verificationShape(command: string): VerificationShape | undefined {
  const runner = RUNNER.exec(command);
  if (!runner || /[;&|\r\n]/.test(command)) return undefined;
  const flags: string[] = [];
  const targets: string[] = [];
  const rest = command.slice(runner.index + runner[0].length);
  for (const word of rest.match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? []) {
    const token = word
      .replaceAll("\\", "/")
      .replace(/^(?:\.\/)+/, "")
      .replace(/^["']|["']$/g, "");
    (token.startsWith("-") ? flags : targets).push(token);
  }
  return {
    runner: runner[0]
      .toLowerCase()
      .replace(/\s+run\s+/, " ")
      .replace(/\s+/g, " "),
    flags: flags.sort(),
    targets,
  };
}

/** The passing run is the same runner with the same options and names every failed target. */
function answers(passed: VerificationShape, failed: VerificationShape): boolean {
  return (
    passed.runner === failed.runner &&
    passed.flags.join(" ") === failed.flags.join(" ") &&
    failed.targets.length > 0 &&
    failed.targets.every((target) => passed.targets.includes(target))
  );
}

function verificationKey(
  toolName: string,
  input: Record<string, unknown>,
): { key: string; label: string; shape: VerificationShape | undefined } | undefined {
  if (toolName === "project_verify") {
    const check = typeof input.check === "string" ? input.check : "check";
    return { key: `project_verify:${check}`, label: `project_verify ${check}`, shape: undefined };
  }
  if (toolName !== "bash" && toolName !== "powershell") return undefined;
  const command = typeof input.command === "string" ? input.command : "";
  if (!isVerificationCommand(command)) return undefined;
  const normalized = command.replace(/\s+/g, " ").trim();
  return {
    key: normalized.slice(0, 200),
    label: normalized.slice(0, 140),
    shape: verificationShape(command),
  };
}

function lastAssistantText(branch: readonly { type?: string; message?: unknown }[]): string {
  for (let index = branch.length - 1; index >= 0; index -= 1) {
    const entry = branch[index];
    const message = entry?.message as { role?: string } | undefined;
    if (entry?.type === "message" && message?.role === "assistant")
      return messageText(message as Record<string, unknown>);
  }
  return "";
}

/**
 * A failed test/build must not disappear behind a later green run. Before a run settles, an
 * unmentioned failed verification forces one more request: rerun it or name it as a blocker.
 * Session 01a246f1 reported "519 unit passed" after two core specs had just failed.
 */
export const verificationLedgerExtension: ExtensionFactory = (pi) => {
  const failed = new Map<string, { label: string; shape: VerificationShape | undefined }>();
  // One nudge can be ignored or answered with a superficial acknowledgement.
  // A second one is cheap and bounded for local models; cloud models get one
  // nudge so a failed check cannot silently disappear behind a green run.
  const maxNudges = (ctx: { model?: unknown }) =>
    ctx.model && !isLoopbackModel(ctx.model as never) ? 1 : 2;
  let nudges = 0;
  let awaitingUser = false;
  pi.on("before_agent_start", (event) => {
    if (event.messageType === "custom") return;
    failed.clear();
    nudges = 0;
    awaitingUser = false;
  });
  pi.on("tool_result", (event, ctx) => {
    if (!ctx.model) return;
    if (
      !event.isError &&
      (event.toolName === "ask_user" ||
        (event.toolName === "goal_status" && event.input?.action === "blocked"))
    )
      awaitingUser = true;
    const entry = verificationKey(event.toolName, event.input ?? {});
    if (!entry) return;
    if (event.isError) failed.set(entry.key, { label: entry.label, shape: entry.shape });
    else {
      failed.delete(entry.key);
      // A wider run that passed includes the failed one (R9 T01: one red file, then two green).
      if (entry.shape)
        for (const [key, record] of failed)
          if (record.shape && answers(entry.shape, record.shape)) failed.delete(key);
    }
  });
  pi.on("agent_before_settle", (event, ctx) => {
    if (event.outcome !== "completed" || nudges >= maxNudges(ctx) || failed.size === 0) return;
    // The returned context entry makes continuation valid even after a final assistant reply.
    if (!ctx.model) return;
    const text = lastAssistantText(ctx.sessionManager.getBranch());
    const admittedFailure =
      /fail|failed|ошиб|провал|упал|не прошл|pre-existing|preexisting|baseline|предсуществ|до (?:моих )?правок|before (?:my|the) change/i.test(
        text,
      );
    const mentioned = [...failed.keys()].every((key) => {
      const tokens = reportTokens(key);
      // A generic check such as `npm test` has no distinctive token to look for;
      // the admitted-failure sentence is then the only acknowledgement required.
      return (
        tokens.length === 0 ||
        tokens.some((token) => text.toLowerCase().includes(token.toLowerCase()))
      );
    });
    if (admittedFailure && mentioned) return;
    nudges += 1;
    const labels = [...failed.values()].slice(0, 3).map((record) => record.label);
    return {
      continue: !awaitingUser,
      entries: [
        {
          type: "custom_message" as const,
          customType: "pi-gui.verification-ledger",
          display: true,
          content:
            `Unresolved failed check: ${labels.map((label) => `\`${label}\``).join(", ")}. ` +
            (awaitingUser
              ? "Waiting for the user's decision; no automatic retry was started."
              : "Rerun it successfully or name it as a blocker in the final report; do not claim the task is done while it fails."),
        },
      ],
    };
  });
};
