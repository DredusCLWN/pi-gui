import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { testStorageRoot } from "./test-storage.cjs";

await test("test scratch is bounded on runner exit and live apps prevent cleanup", async (t) => {
  await mkdir(testStorageRoot, { recursive: true });
  for (const live of [false, true]) {
    const root = await mkdtemp(join(testStorageRoot, "lifecycle-check-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const script = `import { makeTestDirectory, trackTestProcess } from ${JSON.stringify(new URL("./test-storage.cjs", import.meta.url).href)};
      for (let i=0;i<5;i++) { const dir=await makeTestDirectory('profile-'); ${live ? `trackTestProcess(dir, ${process.pid});` : ""} }`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, PI_APP_TEST_STORAGE_DIR: root },
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal((await readdir(join(root, "tmp"))).length, live ? 5 : 2);
    if (!live) {
      const again = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
        env: { ...process.env, PI_APP_TEST_STORAGE_DIR: root },
        encoding: "utf8",
        windowsHide: true,
      });
      assert.equal(again.status, 0, again.stderr);
      assert.equal(
        (await readdir(join(root, "tmp"))).length,
        2,
        "retention applies across runners",
      );
    }
  }
});
