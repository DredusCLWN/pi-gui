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

await test("Playwright through pnpm exec or npx is a standalone verification command", () => {
  for (const command of [
    "pnpm exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/a.spec.ts",
    "pnpm --filter @pi-gui/desktop exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/a.spec.ts",
    "npx playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/a.spec.ts",
  ]) {
    assert.equal(isVerificationCommand(command), true, command);
    assert.equal(checkCommand(command), true, command);
  }
  assert.equal(
    isVerificationCommand(
      "pnpm exec playwright test -c apps/desktop/playwright.config.ts apps/desktop/tests/core/a.spec.ts && rm -rf out",
    ),
    false,
  );
});

await test("node --check and quoted CLI arguments are standalone verification commands", () => {
  assert.equal(isVerificationCommand("node --check src/app.js"), true);
  assert.equal(checkCommand("node --check src/app.js"), true);
  const quotedPipe =
    'node --test --test-isolation=none --test-name-pattern="symlink/junction|sibling-prefix|legitimate" test/server.test.js';
  assert.equal(isVerificationCommand(quotedPipe), true);
  assert.equal(checkCommand(quotedPipe), true);
  assert.equal(
    checkCommand(
      'node -e "const x = 1; console.log(x)"',
      "custom probe prints the response status",
    ),
    true,
  );
  assert.equal(isVerificationCommand("node --check src/app.js; echo done"), false);
  assert.equal(
    isVerificationCommand(
      'node --test --test-name-pattern="a|b" test/x.js | Select-Object -First 1',
    ),
    false,
  );
});
