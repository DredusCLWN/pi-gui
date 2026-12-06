import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isLocalCompletions } from "./local-context-budget.js";
import { transcriptOutputTool } from "./transcript-output.js";

type SearchTool = Pick<
  ReturnType<ExtensionAPI["getAllTools"]>[number],
  "name" | "exposure" | "description" | "parameters"
>;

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
        ) / 4,
      );
    if (used + cost > budget) continue;
    selected.push(tool.name);
    used += cost;
  }
  return selected;
}

export function installToolSearchPreload(pi: ExtensionAPI): void {
  pi.on("tool_call", (event, ctx) => {
    if (event.toolName !== "tool_search" || !ctx.model || !isLocalCompletions(ctx.model)) return;
    const input = event.input as { query?: unknown; limit?: unknown };
    if (input.limit !== undefined || typeof input.query !== "string") return;
    const words = new Set(input.query.match(/[A-Za-z0-9_]+/g));
    const named = pi
      .getAllTools()
      .filter((tool) => words.has(tool.name) && tool.exposure === "deferred");
    if (named.length === 1 || (ctx.model.contextWindow > 0 && ctx.model.contextWindow <= 12_288))
      input.limit = 1;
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
    const raw = await readFile(join(ctx.cwd, ".pi", "tool-search.json"), "utf8").catch(
      () => undefined,
    );
    if (!raw) return;
    let settings: unknown;
    try {
      settings = JSON.parse(raw);
    } catch {
      return;
    }
    if (
      !settings ||
      typeof settings !== "object" ||
      !("preloadPercent" in settings) ||
      typeof settings.preloadPercent !== "number"
    )
      return;
    const names = selectDeferredToolPreload(
      pi.getAllTools(),
      active,
      ctx.model.contextWindow,
      settings.preloadPercent,
    );
    if (names.length) pi.setActiveTools([...active, ...names]);
  });
}
