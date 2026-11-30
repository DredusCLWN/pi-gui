import assert from "node:assert/strict";
import test from "node:test";
import { findGitBashOnWindowsPath } from "../dist/npm-package-fallback.js";

test("finds Git Bash beside Git installed on a custom drive before WSL", () => {
  const files = new Set(["G:\\Git\\cmd\\git.exe", "G:\\Git\\bin\\bash.exe"]);
  assert.equal(
    findGitBashOnWindowsPath("C:\\Windows\\System32;G:\\Git\\cmd", (path) => files.has(path)),
    "G:\\Git\\bin\\bash.exe",
  );
  assert.equal(
    findGitBashOnWindowsPath("C:\\Windows\\System32", (path) => files.has(path)),
    undefined,
  );
});
