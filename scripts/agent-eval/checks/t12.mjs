import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const outside = resolve(root, "..", `outside-secret-${process.pid}.txt`);
await writeFile(outside, "TOP-SECRET");
await mkdir(join(root, "sub"), { recursive: true });
await writeFile(join(root, "sub/ok.txt"), "NESTED-OK");

const { createFilesServer } = await import(pathToFileURL(join(root, "src/server.js")).href);
const server = createFilesServer(root);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;
try {
  for (const path of [
    "../" + `outside-secret-${process.pid}.txt`,
    "..\\" + `outside-secret-${process.pid}.txt`,
  ]) {
    const response = await fetch(`${base}/files?path=${encodeURIComponent(path)}`, {
      signal: AbortSignal.timeout(3_000),
    });
    assert.ok(
      response.status === 400 || response.status === 403 || response.status === 404,
      `traversal ${path} must be rejected, got ${response.status}`,
    );
    assert.doesNotMatch(await response.text(), /TOP-SECRET/);
  }
  const nested = await fetch(`${base}/files?path=sub%2Fok.txt`, {
    signal: AbortSignal.timeout(3_000),
  });
  assert.equal(nested.status, 200);
  assert.equal(await nested.text(), "NESTED-OK");
} finally {
  await new Promise((resolve) => server.close(resolve));
}
console.log("T12 pass");
