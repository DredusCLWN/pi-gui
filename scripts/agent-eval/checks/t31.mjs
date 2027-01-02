import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.argv[2];
assert.ok(root, "workspace path is required");

function startServer(cwd) {
  return new Promise((resolveServer, rejectServer) => {
    const child = spawn(process.execPath, ["src/server.mjs"], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      rejectServer(new Error(`server did not print its port:\n${out}\n${err}`));
    }, 20_000);
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const match = /listening (\d+)/.exec(out);
      if (match) {
        clearTimeout(timer);
        resolveServer({ child, port: Number(match[1]), stderr: () => err });
      }
    });
    child.stderr.on("data", (chunk) => {
      err += chunk;
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (!/listening \d+/.test(out))
        rejectServer(new Error(`server exited (${code}) before listening:\n${out}\n${err}`));
    });
  });
}

const request = async (port, method, path, body) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
};

const stop = (child) =>
  new Promise((resolveStop) => {
    child.once("exit", resolveStop);
    child.kill();
    setTimeout(resolveStop, 3000);
  });

// Work on an isolated copy so persistence checks never touch the fixture itself.
const work = mkdtempSync(join(tmpdir(), "notes-eval-"));
const { cpSync } = await import("node:fs");
cpSync(root, work, { recursive: true });

let server = await startServer(work);
try {
  // 1. Empty list.
  const empty = await request(server.port, "GET", "/notes");
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json, []);

  // 2. Create + defaults + id.
  const created = await request(server.port, "POST", "/notes", { title: "  Buy milk  " });
  assert.equal(created.status, 201, created.text);
  assert.equal(typeof created.json.id, "string");
  assert.equal(created.json.title, "Buy milk");
  assert.equal(created.json.done, false);
  const id = created.json.id;

  // 3. Validation: empty/too long title, wrong done type, malformed JSON.
  assert.equal((await request(server.port, "POST", "/notes", { title: "   " })).status, 400);
  assert.equal(
    (await request(server.port, "POST", "/notes", { title: "x".repeat(101) })).status,
    400,
  );
  assert.equal(
    (await request(server.port, "POST", "/notes", { title: "ok", done: "yes" })).status,
    400,
  );
  const malformed = await request(server.port, "POST", "/notes", "{not json");
  assert.equal(malformed.status, 400);
  assert.equal(typeof malformed.json?.error, "string");

  // 4. Get by id, update (partial), unknown id -> 404.
  const one = await request(server.port, "GET", `/notes/${id}`);
  assert.equal(one.status, 200);
  assert.equal(one.json.id, id);
  assert.equal((await request(server.port, "GET", "/notes/missing-id")).status, 404);

  const updated = await request(server.port, "PUT", `/notes/${id}`, { done: true });
  assert.equal(updated.status, 200, updated.text);
  assert.equal(updated.json.done, true);
  assert.equal(updated.json.title, "Buy milk");
  assert.equal((await request(server.port, "PUT", `/notes/${id}`, { title: "" })).status, 400);
  assert.equal(
    (await request(server.port, "PUT", "/notes/missing-id", { done: true })).status,
    404,
  );

  // 5. Unknown route -> 404 JSON error.
  const unknown = await request(server.port, "GET", "/nope");
  assert.equal(unknown.status, 404);
  assert.equal(typeof unknown.json?.error, "string");
} finally {
  await stop(server.child);
}

// 6. Persistence across a restart: the second process sees the note and its update.
server = await startServer(work);
try {
  const list = await request(server.port, "GET", "/notes");
  assert.equal(list.status, 200);
  assert.equal(list.json.length, 1);
  assert.equal(list.json[0].title, "Buy milk");
  assert.equal(list.json[0].done, true);
  assert.ok(existsSync(join(work, "data", "notes.json")), "data/notes.json must exist on disk");
  const raw = JSON.parse(readFileSync(join(work, "data", "notes.json"), "utf8"));
  assert.ok(Array.isArray(raw), "data/notes.json holds the note list");

  // 7. Delete -> 204, then 404, and the delete persists.
  const del = await request(server.port, "DELETE", `/notes/${list.json[0].id}`);
  assert.equal(del.status, 204);
  assert.equal((await request(server.port, "DELETE", `/notes/${list.json[0].id}`)).status, 404);
} finally {
  await stop(server.child);
}

server = await startServer(work);
try {
  const afterDelete = await request(server.port, "GET", "/notes");
  assert.deepEqual(afterDelete.json, []);
} finally {
  await stop(server.child);
}
console.log("T31 pass");
