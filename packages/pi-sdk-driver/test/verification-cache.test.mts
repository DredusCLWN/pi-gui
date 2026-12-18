import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  cachedVerificationMessage,
  truncateCachedOutput,
  VerificationCheckCache,
  verificationCacheKey,
} from "../dist/verification-check-cache.js";
import {
  createAgentPermissionPolicy,
  installPermissionShellTools,
} from "../dist/agent-permissions.js";

await test("only verification commands get a cache key and keys include cwd", () => {
  assert.equal(verificationCacheKey("echo hello", "C:/work"), undefined);
  assert.ok(verificationCacheKey("cargo test --quiet", "C:/work/a"));
  assert.notEqual(
    verificationCacheKey("cargo test --quiet", "C:/work/a"),
    verificationCacheKey("cargo test --quiet", "C:/work/b"),
  );
  assert.equal(
    verificationCacheKey("cargo   test --quiet", "C:/work/a"),
    verificationCacheKey("cargo test --quiet", "C:/work/a"),
  );
});

await test("leading directory change shares a verification cache key", () => {
  assert.equal(
    verificationCacheKey(
      "cd D:/Projects/SusukiGame; cargo test --release --manifest-path Games/bullet-and-blight/Cargo.toml",
      "D:/Projects/SusukiGame",
    ),
    verificationCacheKey(
      "cargo test --release --manifest-path Games/bullet-and-blight/Cargo.toml",
      "D:/Projects/SusukiGame",
    ),
  );
  assert.equal(
    verificationCacheKey("Set-Location apps/desktop; pnpm run typecheck", "D:/work/apps/desktop"),
    verificationCacheKey("pnpm run typecheck", "D:/work/apps/desktop"),
  );
});

await test("cache hits require the same workspace fingerprint and clear resets entries", () => {
  const cache = new VerificationCheckCache();
  const key = verificationCacheKey("cargo test", "C:/work")!;
  cache.set(key, {
    fingerprint: "fp-1",
    output: "test result: ok. 1 passed; 0 failed; 0 ignored;",
    literalOutputLength: 51,
    cachedAt: "2026-12-15T00:00:00.000Z",
    exitCode: 0,
  });
  assert.equal(cache.get(key, "fp-1")?.exitCode, 0);
  assert.equal(cache.get(key, "fp-2"), undefined);
  assert.equal(cache.get(key, "fp-1"), undefined, "mismatch evicts the stale entry");
  cache.set(key, {
    fingerprint: "fp-1",
    output: "",
    literalOutputLength: 0,
    cachedAt: "2026-12-15T00:00:00.000Z",
    exitCode: 0,
  });
  cache.clear();
  assert.equal(cache.size, 0);
});

await test("cache hits are invalidated by a newer source mutation generation", () => {
  const cache = new VerificationCheckCache();
  const key = verificationCacheKey("cargo test", "C:/work")!;
  cache.set(key, {
    fingerprint: "fp-1",
    output: "1 passed",
    literalOutputLength: 8,
    cachedAt: "2026-12-15T00:00:00.000Z",
    exitCode: 0,
    sourceGeneration: 1,
  });
  assert.equal(cache.get(key, "fp-1", 1)?.exitCode, 0);
  assert.equal(cache.get(key, "fp-1", 2), undefined);
  assert.equal(cache.size, 0, "generation mismatch evicts the stale entry");
});

await test("cached output is bounded and the message names the cached result", () => {
  const output = "x".repeat(20_000);
  const truncated = truncateCachedOutput(output);
  assert.equal(truncated.literalLength, 20_000);
  assert.ok(truncated.text.length < 12_300);
  assert.match(truncated.text, /Cached output truncated to last 12000 chars/);
  const message = cachedVerificationMessage(
    {
      fingerprint: "fp",
      output: "test result: ok. 2 passed; 0 failed; 0 ignored;",
      literalOutputLength: 47,
      cachedAt: "2026-12-15T00:00:00.000Z",
      exitCode: 0,
    },
    "cargo test",
  );
  assert.match(message, /already succeeded on an unchanged workspace/);
  assert.match(message, /no shell rerun was performed/);
  assert.match(message, /test result: ok\. 2 passed/);
});

await test("a repeated successful check does not rerun the shell until files change", async () => {
  if (process.platform !== "win32") return; // uses the real PowerShell tool path
  const root = await mkdtemp(join(tmpdir(), "pi-gui-verification-cache-"));
  try {
    await writeFile(
      join(root, "Cargo.toml"),
      '[package]\nname = "cache-smoke"\nversion = "0.1.0"\nedition = "2021"\n',
    );
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src", "main.rs"), "fn main() {}\n");
    await writeFile(join(root, "state.txt"), "one\n");
    const tools = new Map<string, ToolDefinition>();
    const handlers = new Map<string, (event: unknown) => unknown>();
    const policy = createAgentPermissionPolicy(root, { getMode: () => "full" });
    installPermissionShellTools(
      {
        on(name: string, handler: (event: unknown) => unknown) {
          handlers.set(name, handler);
        },
        registerTool(tool: ToolDefinition) {
          tools.set(tool.name, tool);
        },
      } as never,
      policy,
    );
    const shell = tools.get("powershell")!;
    const ctx = {
      cwd: root,
      hasUI: false,
      sessionManager: { getSessionId: () => "test", getSessionFile: () => undefined },
    } as never;
    const command = "cargo fmt --check";
    const first = await shell.execute("first", { command, timeout: 20 }, undefined, undefined, ctx);
    assert.doesNotMatch(JSON.stringify(first.content), /Cached verification result/);

    const second = await shell.execute(
      "second",
      { command, timeout: 20 },
      undefined,
      undefined,
      ctx,
    );
    assert.match(JSON.stringify(second.content), /Cached verification result/);
    assert.equal(
      (second.details as { piGuiVerificationCache?: { hit?: boolean } }).piGuiVerificationCache
        ?.hit,
      true,
    );
    assert.equal((second.details as { piGuiShell?: { cwd?: string } }).piGuiShell?.cwd, root);

    // A planned edit/write in the same batch bumps the mutation generation; the cached
    // result from before the edit must not be served even when the fingerprint matched.
    policy.bumpSourceMutationGeneration();
    const afterMutation = await shell.execute(
      "after-mutation",
      { command, timeout: 20 },
      undefined,
      undefined,
      ctx,
    );
    assert.doesNotMatch(JSON.stringify(afterMutation.content), /Cached verification result/);
    const cachedAfterMutation = await shell.execute(
      "after-mutation-cache",
      { command, timeout: 20 },
      undefined,
      undefined,
      ctx,
    );
    assert.match(JSON.stringify(cachedAfterMutation.content), /Cached verification result/);

    handlers.get("before_agent_start")?.({ messageType: "user" });
    const afterNewTurn = await shell.execute(
      "after-new-turn",
      { command, timeout: 20 },
      undefined,
      undefined,
      ctx,
    );
    assert.doesNotMatch(JSON.stringify(afterNewTurn.content), /Cached verification result/);

    await writeFile(join(root, "state.txt"), "two\n");
    const third = await shell.execute("third", { command, timeout: 20 }, undefined, undefined, ctx);
    assert.doesNotMatch(JSON.stringify(third.content), /Cached verification result/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
