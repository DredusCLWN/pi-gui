import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createAssistantMessageEventStream, type AssistantMessage } from "@earendil-works/pi-ai";
import type { AgentSessionRuntime } from "@earendil-works/pi-coding-agent";
import type { SessionDriverEvent } from "@pi-gui/session-driver";
import { JsonCatalogStore } from "@pi-gui/catalogs/node";
import { PiSdkDriver } from "../dist/pi-sdk-driver.js";
import { createAgentSessionRuntimeWithNpmFallback } from "../dist/npm-package-fallback.js";

type StreamModel = Parameters<AgentSessionRuntime["session"]["agent"]["streamFunction"]>[0];

// The reply text is ~62k tokens by pi's chars/4 fallback, while the provider
// reports 40k. A fallback estimate therefore inflates the meter instead of
// merely replacing valid usage.
const PROVIDER_USAGE = {
  input: 35_000,
  output: 5_000,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 40_000,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function successResponse(model: StreamModel, text: string) {
  const stream = createAssistantMessageEventStream();
  const message: AssistantMessage = {
    role: "assistant",
    content: [{ type: "text", text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: PROVIDER_USAGE,
    stopReason: "stop",
    timestamp: Date.now(),
  };
  stream.push({ type: "start", partial: { ...message, content: [] } });
  stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
  stream.push({ type: "done", reason: "stop", message });
  return stream;
}

function timeoutResponse(model: StreamModel) {
  const stream = createAssistantMessageEventStream();
  const message: AssistantMessage = {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    errorMessage: "Request timed out.",
    timestamp: Date.now(),
  };
  stream.push({ type: "start", partial: { ...message, content: [] } });
  stream.push({ type: "error", reason: "error", error: message });
  return stream;
}

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "pi-gui-retry-context-usage-"));
  const agentDir = join(root, "agent");
  const cwd = join(root, "workspace");
  await mkdir(agentDir);
  await mkdir(cwd);
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(() => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("retry context usage tests must never use the network");
  });
  t.after(() => assert.equal(fetch.mock.callCount(), 0));
  await writeFile(join(agentDir, "auth.json"), "{}");
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      packages: [],
      compaction: { enabled: false },
      cacheWarming: "off",
      retry: { enabled: true, maxRetries: 2, baseDelayMs: 1, maxAgentDelayMs: 5 },
    }),
  );
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        "usage-test": {
          baseUrl: "http://127.0.0.1:9/never-contact",
          apiKey: "LOCAL_TEST_CANARY",
          api: "openai-completions",
          models: [{ id: "scripted", input: ["text"], contextWindow: 128000, maxTokens: 4096 }],
        },
      },
    }),
  );
  let requests = 0;
  const driver = new PiSdkDriver({
    agentDir,
    catalogStorage: new JsonCatalogStore({ catalogFilePath: join(root, "catalogs.json") }),
    createAgentSessionRuntimeImpl: async (createOptions) => {
      const runtime = await createAgentSessionRuntimeWithNpmFallback({
        ...createOptions,
        tools: [],
      });
      runtime.session.agent.streamFunction = (model: StreamModel) => {
        const index = requests++;
        // First request succeeds with real provider usage; every attempt of the
        // second turn hits the retryable provider timeout.
        if (index >= 1) return timeoutResponse(model);
        return successResponse(model, "word ".repeat(50_000));
      };
      return runtime;
    },
  });
  const { workspace } = await driver.syncWorkspace(cwd, "Retry usage");
  const snapshot = await driver.createSession(workspace, {
    initialModel: { provider: "usage-test", modelId: "scripted" },
  });
  const events: SessionDriverEvent[] = [];
  const changed = new Set<() => void>();
  const unsubscribe = driver.subscribe(snapshot.ref, (event) => {
    events.push(event);
    for (const notify of changed) notify();
  });
  t.after(async () => {
    unsubscribe();
    await driver.closeSession(snapshot.ref);
  });
  const until = (predicate: () => boolean) => {
    if (predicate()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        changed.delete(check);
        reject(new Error("Timed out waiting for driver event"));
      }, 5000);
      const check = () => {
        if (!predicate()) return;
        clearTimeout(timer);
        changed.delete(check);
        resolve();
      };
      changed.add(check);
    });
  };
  return {
    driver,
    ref: snapshot.ref,
    events,
    requests: () => requests,
    async send(text: string): Promise<readonly SessionDriverEvent[]> {
      const start = events.length;
      await driver.sendUserMessage(snapshot.ref, { text });
      await until(() =>
        events
          .slice(start)
          .some((event) => event.type === "runCompleted" || event.type === "runFailed"),
      );
      return events.slice(start);
    },
  };
}

await test("timeout retries keep the last provider context usage instead of re-estimating the transcript", async (t) => {
  const h = await fixture(t);
  const first = await h.send("First question ".repeat(200));
  const firstCompleted = first.find((event) => event.type === "runCompleted");
  assert.ok(firstCompleted?.type === "runCompleted", "first run completes");
  assert.equal(firstCompleted.snapshot.usage?.context?.tokens, PROVIDER_USAGE.totalTokens);

  // The timeout produces an error assistant message and pi appends a context_edit
  // that hides that failed attempt from the model projection. Usage must stay valid.
  const retryRun = await h.send("Second question ".repeat(200));
  assert.equal(h.requests(), 4, "the second turn made the initial attempt plus maxRetries retries");
  assert.ok(
    retryRun.some((event) => event.type === "runFailed"),
    "the exhausted retry turn reports a failed run",
  );
  const retryEvents = retryRun.filter(
    (event): event is Extract<SessionDriverEvent, { type: "sessionUpdated" }> =>
      event.type === "sessionUpdated",
  );
  for (const event of retryEvents) {
    const context = event.snapshot.usage?.context;
    assert.ok(context, "context usage is reported");
    const tokens = context.tokens;
    assert.ok(
      tokens !== null &&
        tokens >= PROVIDER_USAGE.totalTokens &&
        tokens <= PROVIDER_USAGE.totalTokens + 10_000,
      `context tokens must stay on the provider usage (+ bounded trailing estimate) after retry: got ${tokens}`,
    );
  }

  const latest = h.events.filter((event) => event.type === "sessionUpdated").at(-1);
  assert.ok(latest?.type === "sessionUpdated");
  const finalTokens = latest.snapshot.usage?.context?.tokens;
  assert.ok(
    finalTokens !== null &&
      finalTokens !== undefined &&
      finalTokens >= PROVIDER_USAGE.totalTokens &&
      finalTokens <= PROVIDER_USAGE.totalTokens + 10_000,
    `exhausted retries must not replace provider usage with the chars/4 estimate: got ${finalTokens}`,
  );
});
