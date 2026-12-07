import assert from "node:assert/strict";
import test from "node:test";
import {
  checkCommand,
  isVerificationCommand,
  runsVerificationCommand,
} from "../dist/verification-command.js";

await test("a leading cd or Set-Location does not invalidate a standalone check", () => {
  for (const command of [
    "cd D:\\Projects\\PIGUI; pnpm test:desktop-unit",
    'Set-Location "D:\\Projects\\PIGUI"; pnpm test:desktop-unit',
    "Push-Location D:\\Projects\\PIGUI; pnpm --filter @pi-gui/desktop typecheck",
  ]) {
    assert.equal(checkCommand(command), true, command);
    assert.equal(isVerificationCommand(command), true, command);
  }
  // A real compound command after the directory change is still rejected.
  assert.equal(checkCommand("cd D:\\Projects\\PIGUI; pnpm test; rm result.txt"), false);
  assert.equal(isVerificationCommand("cd D:\\Projects\\PIGUI; pnpm test; rm result.txt"), false);
  assert.equal(runsVerificationCommand("cd D:\\Projects\\PIGUI; pnpm test"), true);
  assert.equal(isVerificationCommand("Get-ChildItem -Recurse"), false);
});
