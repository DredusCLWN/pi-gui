import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateComposerSuggestion } from "../dist/composer-suggestion-generator.js";

await test("composer suggestion is bounded, tool-free, redacted and reports usage", async () => {
  const requests: Record<string, unknown>[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => {
      body += String(chunk);
    });
    request.on("end", () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.end(
        'data: {"id":"hint","object":"chat.completion.chunk","created":1,"model":"hint","choices":[{"index":0,"delta":{"content":"Suggestion: \\"Запусти проверки и покажи результат.\\""},"finish_reason":null}]}\n\ndata: {"id":"hint","object":"chat.completion.chunk","created":1,"model":"hint","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":321,"completion_tokens":12,"total_tokens":333}}\n\ndata: [DONE]\n\n',
      );
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const agentDir = await mkdtemp(join(tmpdir(), "pi-composer-suggestion-"));
    await writeFile(join(agentDir, "auth.json"), "{}");
    await writeFile(
      join(agentDir, "models.json"),
      JSON.stringify({
        providers: {
          local: {
            api: "openai-completions",
            apiKey: "local",
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
            models: [
              {
                id: "hint",
                contextWindow: 8192,
                maxTokens: 4096,
                reasoning: true,
                thinkingLevelMap: { off: "off", high: "high" },
                compat: { supportsReasoningEffort: true },
              },
            ],
          },
        },
      }),
    );
    const syntheticToken = "ghp_" + "b".repeat(36);
    const tailMarker = "TAIL_MARKER_SHOULD_NOT_APPEAR";
    const result = await generateComposerSuggestion(
      { workspaceId: agentDir, path: agentDir },
      {
        context: `User: Исправь тест.\nAssistant: Тест падает.\n${syntheticToken} ${"detail ".repeat(1000)} ${tailMarker}`,
        language: "ru",
        model: { provider: "local", modelId: "hint" },
      },
      { agentDir },
    );
    assert.equal(result?.text, "Запусти проверки и покажи результат.");
    assert.equal(result?.usage?.output, 12);
    assert.equal(result?.usage?.total, 333);
    assert.ok((result?.usage?.input ?? 0) > 0);
    assert.equal(requests.length, 1);
    const request = requests[0]!;
    assert.equal(request.model, "hint");
    assert.ok(Number(request.max_tokens ?? request.max_completion_tokens) <= 1024);
    assert.ok(!request.tools || (Array.isArray(request.tools) && request.tools.length === 0));
    assert.equal(request.reasoning_effort, "off");
    const serialized = JSON.stringify(request);
    assert.equal(serialized.includes(syntheticToken), false);
    assert.equal(serialized.includes(tailMarker), false);
    assert.ok(serialized.includes("Исправь тест."));
    assert.ok(serialized.length < 5000);

    const empty = await generateComposerSuggestion(
      { workspaceId: agentDir, path: agentDir },
      { context: "   ", model: { provider: "local", modelId: "hint" } },
      { agentDir },
    );
    assert.equal(empty, null);
    assert.equal(requests.length, 1);
  } finally {
    server.closeAllConnections();
    server.close();
    await once(server, "close");
  }
});
