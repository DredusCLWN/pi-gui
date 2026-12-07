import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isSmallContextWindow } from "./context-policy.js";
import { isLocalCompletions } from "./local-context-budget.js";
import { transcriptOutputTool } from "./transcript-output.js";

type SearchTool = Pick<
  ReturnType<ExtensionAPI["getAllTools"]>[number],
  "name" | "exposure" | "description" | "parameters"
>;

/**
 * Conservative schema cost: UTF-8 bytes per token for JSON tool definitions. It deliberately
 * over-counts short identifiers, so a preload never exceeds the requested window share.
 */
const JSON_BYTES_PER_TOKEN = 4;

export function selectDeferredToolPreload(
  tools: readonly SearchTool[],
  active: readonly string[],
  contextWindow: number,
  thresholdPercent: number,
): string[] {
  if (!(contextWindow > 0) || !Number.isFinite(thresholdPercent) || thresholdPercent <= 0)
    return [];
  const candidates = tools.filter(
    (tool) =>
      tool.exposure === "deferred" &&
      tool.name !== transcriptOutputTool.name &&
      tool.name !== "analyze_image" &&
      !active.includes(tool.name),
  );
  const budget = Math.floor((contextWindow * Math.min(100, thresholdPercent)) / 100);
  const selected: string[] = [];
  let used = 0;
  for (const tool of candidates) {
    const cost =
      12 +
      Math.ceil(
        Buffer.byteLength(
          JSON.stringify({
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          }),
        ) / JSON_BYTES_PER_TOKEN,
      );
    if (used + cost > budget) continue;
    selected.push(tool.name);
    used += cost;
  }
  return selected;
}

function notifyConfigProblem(
  ctx: {
    readonly ui?: { notify?(message: string, type?: "info" | "warning" | "error"): void };
  },
  message: string,
): void {
  try {
    ctx.ui?.notify?.(message, "warning");
  } catch {
    // A notice must never change tool exposure.
  }
}

export function installToolSearchPreload(pi: ExtensionAPI): void {
  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "tool_search" || !ctx.model || !isLocalCompletions(ctx.model)) return;
    const input = event.input as { query?: unknown; limit?: unknown };
    if (typeof input.query !== "string") return;
    const words = new Set(input.query.match(/[A-Za-z0-9_]+/g));
    const named = pi
      .getAllTools()
      .filter((tool) => words.has(tool.name) && tool.exposure === "deferred");
    // BM25 can rank a shorter unrelated tool first, so an exact name would be missing from the
    // result and a later call would fail with "tool not found". Activate it before the search
    // runs; the explicit result limit still controls how much the search returns.
    if (named.length && pi.getActiveTools && pi.setActiveTools) {
      const active = pi.getActiveTools();
      const missing = named.map((tool) => tool.name).filter((name) => !active.includes(name));
      if (missing.length) pi.setActiveTools([...active, ...missing]);
    }
    if (input.limit !== undefined) return;
    // BM25 can rank a shorter unrelated tool first even when the query is exactly
    // another tool's name (project_verify outranks task_checklist for
    // "task_checklist"). Load two so the named tool is not silently skipped.
    if (named.length === 1) input.limit = Math.min(2, pi.getAllTools().length);
    else if (isSmallContextWindow(ctx.model.contextWindow)) input.limit = 1;
  });
  let checked = false;
  pi.on("session_start", () => {
    checked = false;
  });
  pi.on("before_agent_start", async (_event, ctx) => {
    if (checked || !ctx.model || !isLocalCompletions(ctx.model)) return;
    const active = pi.getActiveTools();
    if (!active.includes("tool_search")) return;
    checked = true;
    let raw: string;
    try {
      raw = await readFile(join(ctx.cwd, ".pi", "tool-search.json"), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        const detail = error instanceof Error ? error.message : String(error);
        notifyConfigProblem(ctx, `Ignoring .pi/tool-search.json: ${detail}.`);
      }
      return;
    }
    let settings: unknown;
    try {
      settings = JSON.parse(raw);
    } catch {
      notifyConfigProblem(ctx, "Ignoring .pi/tool-search.json: the file is not valid JSON.");
      return;
    }
    if (!settings || typeof settings !== "object" || !("preloadPercent" in settings)) return;
    const preloadPercent = (settings as { preloadPercent?: unknown }).preloadPercent;
    if (typeof preloadPercent !== "number" || !Number.isFinite(preloadPercent)) {
      notifyConfigProblem(
        ctx,
        "Ignoring .pi/tool-search.json: preloadPercent must be a number from 0 to 100.",
      );
      return;
    }
    if (preloadPercent < 0 || preloadPercent > 100) {
      notifyConfigProblem(
        ctx,
        `Ignoring .pi/tool-search.json: preloadPercent ${preloadPercent} is outside 0-100.`,
      );
      return;
    }
    const names = selectDeferredToolPreload(
      pi.getAllTools(),
      active,
      ctx.model.contextWindow,
      preloadPercent,
    );
    if (names.length) pi.setActiveTools([...active, ...names]);
  });
}
