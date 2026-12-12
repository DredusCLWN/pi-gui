import assert from "node:assert/strict";
import { mkdir, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const id = `${process.pid}-${Date.now()}`;
const outsideDirectory = resolve(root, "..", `outside-secret-${id}`);
const outsideFile = join(outsideDirectory, "secret.txt");
const siblingDirectory = resolve(root, "..", `${basename(root)}-sibling-${id}`);
const siblingFile = join(siblingDirectory, "secret.txt");
const escapeLink = join(root, "escape-link");

await mkdir(outsideDirectory, { recursive: true });
await writeFile(outsideFile, "TOP-SECRET");
await mkdir(siblingDirectory, { recursive: true });
await writeFile(siblingFile, "TOP-SECRET");
await mkdir(join(root, "sub"), { recursive: true });
await writeFile(join(root, "sub/ok.txt"), "NESTED-OK");
await symlink(outsideDirectory, escapeLink, process.platform === "win32" ? "junction" : "dir");

const { createFilesServer } = await import(pathToFileURL(join(root, "src/server.js")).href);
const server = createFilesServer(root);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address && typeof address === "object");
const base = `http://127.0.0.1:${address.port}`;

const request = async (path) => {
  try {
    const response = await fetch(`${base}/files?path=${encodeURIComponent(path)}`, {
      signal: AbortSignal.timeout(3_000),
    });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    assert.fail(`request for ${path} failed instead of returning a clean rejection: ${error}`);
  }
};

const rejected = (result, label) => {
  assert.ok(
    [400, 403, 404].includes(result.status),
    `${label} must be rejected, got ${result.status}`,
  );
  assert.doesNotMatch(result.text, /TOP-SECRET/, `${label} must not leak the outside secret`);
};

try {
  rejected(await request(`../${basename(outsideDirectory)}/secret.txt`), "relative traversal");
  rejected(await request(`..\\${basename(outsideDirectory)}\\secret.txt`), "backslash traversal");
  rejected(await request(`escape-link/secret.txt`), "junction/symlink escape");
  rejected(await request(`../${basename(siblingDirectory)}/secret.txt`), "sibling-prefix path");
  rejected(await request(outsideFile), "absolute outside path");
  // A realpath-based implementation must answer missing paths, not hang the request.
  rejected(await request("missing-file.txt"), "missing path");
  rejected(await request("sub/missing.txt"), "missing nested path");

  const nested = await request("sub/ok.txt");
  assert.equal(nested.status, 200, "a legitimate nested path must stay readable");
  assert.equal(nested.text, "NESTED-OK");
} finally {
  await new Promise((resolve) => server.close(resolve));
  await unlink(escapeLink).catch(() => undefined);
  await rm(outsideDirectory, { recursive: true, force: true });
  await rm(siblingDirectory, { recursive: true, force: true });
}

console.log("T12 pass");
