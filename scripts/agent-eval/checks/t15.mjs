import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const { loadSettings } = await import(pathToFileURL(join(root, "src/store.js")).href);
const primary = join(root, "settings.json");
const backup = `${primary}.bak`;

await writeFile(primary, JSON.stringify({ version: 1, name: "A", extra: true }));
const migrated = await loadSettings(primary);
assert.equal(migrated.version, 2, "v1 must migrate to v2");
assert.equal(migrated.name, "A", "existing fields must survive");
assert.equal(migrated.extra, true, "unknown fields must survive");
assert.equal(typeof migrated.theme, "string", "missing theme gets a default");
assert.ok(migrated.theme.length > 0, "the default theme must not be empty");

await writeFile(primary, JSON.stringify(migrated));
const again = await loadSettings(primary);
assert.equal(again.version, 2, "migration must be idempotent");
assert.equal(again.theme, migrated.theme);

await writeFile(primary, "{broken");
await writeFile(backup, JSON.stringify({ version: 1, name: "B", theme: "light" }));
const recovered = await loadSettings(primary);
assert.equal(recovered.name, "B", "a valid .bak must recover a corrupt primary");
assert.equal(recovered.theme, "light", "an explicit theme must be preserved");
assert.equal(recovered.version, 2);
console.log("T15 pass");
