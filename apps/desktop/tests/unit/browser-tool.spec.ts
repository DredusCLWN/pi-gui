import { expect, test } from "@playwright/test";
import { createBrowserToolExtension } from "../../electron/browser/browser-tool";
import type { BrowserViewManager } from "../../electron/browser/browser-view";

/** Minimal stand-in for the shared page: records calls and returns scripted DOM facts. */
function fixtureManager() {
  const calls: string[] = [];
  const values = new Map<string, unknown>([
    ["text", "Hello from the browser"],
    ["count", 3],
    ["visible", true],
  ]);
  const manager = {
    navigate: async (url: string) => {
      calls.push(`navigate:${url}`);
      return { url, title: "t", loading: false, canGoBack: false, canGoForward: false };
    },
    back: () => calls.push("back"),
    forward: () => calls.push("forward"),
    reload: () => calls.push("reload"),
    click: async (selector: string) => calls.push(`click:${selector}`),
    fill: async (selector: string, value: string) => calls.push(`fill:${selector}=${value}`),
    press: async (key: string) => calls.push(`press:${key}`),
    screenshot: async () => "C:/tmp/shot.png",
    state: () => ({
      url: "https://example.com/",
      title: "Example",
      loading: false,
      canGoBack: false,
      canGoForward: false,
    }),
    evaluate: async (expression: string) => {
      calls.push(`evaluate:${expression.slice(0, 30)}`);
      if (expression.includes("collect(40)"))
        return {
          text: "Hello from the browser",
          elements: [{ tag: "button", label: "Save", selector: "#save" }],
        };
      if (expression.includes("collect(60)"))
        return [{ tag: "button", label: "Save", selector: "#save" }];
      if (expression.includes("length")) return values.get("count");
      if (expression.includes("getBoundingClientRect")) return values.get("visible");
      if (expression.includes("innerText")) return values.get("text");
      return { tag: "button", label: "Save" };
    },
    getConsoleErrors: () => ["boom"],
    getFailedRequests: () => ["404 /api"],
  } as unknown as BrowserViewManager;
  return { manager, calls };
}

async function toolFor(manager: BrowserViewManager) {
  let tool:
    { execute: (id: string, input: Record<string, unknown>) => Promise<unknown> } | undefined;
  const pi = {
    registerTool: (definition: typeof tool) => {
      tool = definition;
    },
    on: () => undefined,
    getFlag: () => undefined,
    sendUserMessage: () => undefined,
  };
  await createBrowserToolExtension(() => manager)(pi as never);
  if (!tool) throw new Error("browser tool was not registered");
  return tool;
}

const payload = (result: unknown) => {
  const value = result as { content: { text: string }[] };
  return JSON.parse(value.content[0]!.text) as Record<string, unknown>;
};

test("browser tool: навигация, DOM-факты и проверки возвращают числа и вердикты", async () => {
  const { manager, calls } = fixtureManager();
  const tool = await toolFor(manager);
  expect(
    payload(await tool.execute("1", { action: "open", url: "https://example.com" })).opened,
  ).toMatchObject({ url: "https://example.com" });
  await tool.execute("2", { action: "click", selector: "#save" });
  await tool.execute("3", { action: "fill", selector: "#name", value: "Ann" });
  await tool.execute("4", { action: "press", key: "Enter" });
  expect(calls).toContain("click:#save");
  expect(calls).toContain("fill:#name=Ann");
  expect(calls).toContain("press:Enter");
  expect(
    payload(await tool.execute("5", { action: "expectText", selector: "#t", text: "Hello" })).ok,
  ).toBe(true);
  expect(
    payload(await tool.execute("6", { action: "expectCount", selector: ".row", count: 3 })).ok,
  ).toBe(true);
  expect(payload(await tool.execute("7", { action: "expectVisible", selector: "#t" })).ok).toBe(
    true,
  );
  expect(payload(await tool.execute("8", { action: "expectConsoleClean" })).ok).toBe(false);
  expect(payload(await tool.execute("9", { action: "expectNoFailedRequests" })).ok).toBe(false);
  expect(payload(await tool.execute("10", { action: "screenshot" })).file).toBe("C:/tmp/shot.png");
});

test("browser tool: snapshot отдаёт текст и элементы одним вызовом", async () => {
  const { manager } = fixtureManager();
  const tool = await toolFor(manager);
  const shot = payload(await tool.execute("1", { action: "snapshot" }));
  expect(shot).toMatchObject({ url: "https://example.com/", title: "Example" });
  expect(shot.text).toBe("Hello from the browser");
  expect(shot.elements).toEqual([{ tag: "button", label: "Save", selector: "#save" }]);
});

test("browser tool: run выполняет всю последовательность шагов за один вызов", async () => {
  const { manager, calls } = fixtureManager();
  const tool = await toolFor(manager);
  const out = payload(
    await tool.execute("1", {
      action: "run",
      steps: [
        { action: "open", url: "https://example.com" },
        { action: "snapshot" },
        { action: "fill", selector: "#name", value: "Ann" },
        { action: "expectText", selector: "#t", text: "Hello" },
        { action: "screenshot" },
      ],
    }),
  );
  expect(out.ok).toBe(true);
  const results = out.results as Record<string, unknown>[];
  expect(results).toHaveLength(5);
  expect(results[1]).toMatchObject({ text: "Hello from the browser" });
  expect(results[3]).toMatchObject({ ok: true });
  expect(results[4]).toEqual({ file: "C:/tmp/shot.png" });
  expect(calls).toContain("navigate:https://example.com");
  expect(calls).toContain("fill:#name=Ann");
});

test("browser tool: run останавливается на первой неуспешной проверке", async () => {
  const { manager, calls } = fixtureManager();
  const tool = await toolFor(manager);
  const out = payload(
    await tool.execute("1", {
      action: "run",
      steps: [
        { action: "expectText", selector: "#t", text: "Nope" },
        { action: "click", selector: "#after" },
      ],
    }),
  );
  expect(out.ok).toBe(false);
  expect(out.failedAt).toBe(0);
  expect(out.results).toHaveLength(1);
  expect(calls).not.toContain("click:#after");
});

test("browser tool: run отклоняет пустой список и вложенный run", async () => {
  const { manager } = fixtureManager();
  const tool = await toolFor(manager);
  await expect(tool.execute("1", { action: "run", steps: [] })).rejects.toThrow(/non-empty/);
  await expect(
    tool.execute("2", { action: "run", steps: [{ action: "run", steps: [] }] }),
  ).rejects.toThrow(/non-run/);
});

test("browser tool: без селектора действие отклоняется", async () => {
  const { manager } = fixtureManager();
  const tool = await toolFor(manager);
  await expect(tool.execute("1", { action: "click" })).rejects.toThrow(/selector/);
});
