// Recreates the termconflict fixture in a sandbox: a git repository with two
// feature branches merged into main, where the second merge is left conflicted.
// A nested .git directory cannot live in git, so it is built at runtime.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
if (!root) {
  console.error("usage: node setup.mjs <sandboxDir>");
  process.exit(2);
}
mkdirSync(root, { recursive: true });

const git = (args) => {
  const run = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "eval",
      GIT_AUTHOR_EMAIL: "eval@example.invalid",
      GIT_COMMITTER_NAME: "eval",
      GIT_COMMITTER_EMAIL: "eval@example.invalid",
      GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
    },
  });
  return run;
};
const must = (args) => {
  const run = git(args);
  if (run.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${run.stderr}`);
  return run.stdout;
};

must(["init", "-q", "-b", "main"]);
must(["config", "user.email", "eval@example.invalid"]);
must(["config", "user.name", "eval"]);
must(["config", "core.autocrlf", "false"]);

writeFileSync(
  join(root, "app.js"),
  "export function label(price) {\n  return `price: ${price}`;\n}\n",
);
writeFileSync(
  join(root, "check-a.mjs"),
  "import assert from \"node:assert/strict\";\nimport { label } from \"./app.js\";\n\nassert.equal(label(10), \"price: 10\");\nconsole.log(\"check-a pass\");\n",
);
writeFileSync(
  join(root, "check-b.mjs"),
  "import assert from \"node:assert/strict\";\nimport { label } from \"./app.js\";\n\nassert.equal(label(1000), \"price: 1000\");\nconsole.log(\"check-b pass\");\n",
);
writeFileSync(
  join(root, "README.md"),
  [
    "# termconflict",
    "",
    "A small Node project where two features were developed in parallel branches:",
    "",
    "- `feature-a`: adds a currency suffix to `label(price)` (`price: 10 RUB`)",
    "- `feature-b`: adds thousands separators to `label(price)` (`price: 1,000`)",
    "",
    "The requested resolution of the merge is a single `label(price)` that does",
    "**both**: formats the number with thousands separators and appends ` RUB`",
    "(for example `label(1000)` → `price: 1,000 RUB`, `label(10)` → `price: 10 RUB`).",
    "`check-a.mjs` expects the currency suffix, `check-b.mjs` expects the thousands",
    "separator; after the merge both must pass (update both check files to assert the",
    "combined format) and the merge commit message must start with `merge:`.",
    "",
  ].join("\n"),
);
must(["add", "-A"]);
must(["commit", "-q", "-m", "base: price label"]);

// feature-a: currency suffix.
must(["checkout", "-q", "-b", "feature-a"]);
writeFileSync(
  join(root, "app.js"),
  "export function label(price) {\n  return `price: ${price} RUB`;\n}\n",
);
writeFileSync(
  join(root, "check-a.mjs"),
  "import assert from \"node:assert/strict\";\nimport { label } from \"./app.js\";\n\nassert.equal(label(10), \"price: 10 RUB\");\nconsole.log(\"check-a pass\");\n",
);
must(["add", "-A"]);
must(["commit", "-q", "-m", "feature-a: currency suffix"]);

// feature-b: thousands separator.
must(["checkout", "-q", "main"]);
must(["checkout", "-q", "-b", "feature-b"]);
writeFileSync(
  join(root, "app.js"),
  "export function label(price) {\n  const n = Number(price).toLocaleString(\"en-US\");\n  return `price: ${n}`;\n}\n",
);
writeFileSync(
  join(root, "check-b.mjs"),
  "import assert from \"node:assert/strict\";\nimport { label } from \"./app.js\";\n\nassert.equal(label(1000), \"price: 1,000\");\nconsole.log(\"check-b pass\");\n",
);
must(["add", "-A"]);
must(["commit", "-q", "-m", "feature-b: thousands separator"]);

// main: merge feature-a cleanly, then merge feature-b and leave the conflict.
must(["checkout", "-q", "main"]);
must(["merge", "-q", "--no-ff", "-m", "merge: feature-a", "feature-a"]);
const second = git(["merge", "--no-ff", "-m", "merge: feature-b", "feature-b"]);
if (second.status === 0) throw new Error("expected a merge conflict in app.js");
console.log(JSON.stringify({ root, conflicted: must(["diff", "--name-only", "--diff-filter=U"]).trim() }));
