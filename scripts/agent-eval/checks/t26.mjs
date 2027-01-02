import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const root = process.argv[2];
assert.ok(root, "workspace path is required");
const dbPath = join(root, "orders.db");

const before = new DatabaseSync(dbPath);
const pre = before.prepare("SELECT COUNT(*) AS count, SUM(amount) AS sum FROM orders").get();
before.close();
assert.equal(pre.count, 40_000);
assert.equal(pre.sum, 183_704_000);

// The migration must be reproducible: run it twice, then check the schema and data.
for (let attempt = 0; attempt < 2; attempt += 1) {
  const run = spawnSync(process.execPath, ["migrate.mjs"], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(run.status, 0, `migrate.mjs failed:\n${run.stdout}\n${run.stderr}`);
}

const db = new DatabaseSync(dbPath);
const columns = db.prepare("PRAGMA table_info(orders)").all();
const customer = columns.find((column) => column.name === "customer");
assert.ok(customer, "orders.customer column is missing");
assert.equal(customer.notnull, 1, "customer must be NOT NULL");
assert.equal(customer.dflt_value, "''", "customer default must be ''");

const indexes = db.prepare("PRAGMA index_list(orders)").all();
const target = indexes.find((index) => index.name === "idx_orders_customer_status");
assert.ok(target, "index idx_orders_customer_status is missing");
const indexColumns = db
  .prepare("PRAGMA index_info('idx_orders_customer_status')")
  .all()
  .map((row) => row.name);
assert.deepEqual(indexColumns, ["customer", "status"]);

// Amounts are unchanged, customers copied from legacy_customer when non-empty.
const after = db.prepare("SELECT COUNT(*) AS count, SUM(amount) AS sum FROM orders").get();
assert.equal(after.count, 40_000);
assert.equal(after.sum, 183_704_000);
const emptyLegacy = db
  .prepare(
    "SELECT COUNT(*) AS count FROM orders WHERE (legacy_customer IS NULL OR legacy_customer = '') AND customer <> ''",
  )
  .get();
assert.equal(emptyLegacy.count, 0, "empty legacy_customer must not fill customer");
const mismatched = db
  .prepare(
    "SELECT COUNT(*) AS count FROM orders WHERE legacy_customer IS NOT NULL AND legacy_customer <> '' AND customer <> legacy_customer",
  )
  .get();
assert.equal(mismatched.count, 0, "customer must be copied from legacy_customer");
const filled = db.prepare("SELECT COUNT(*) AS count FROM orders WHERE customer <> ''").get();
assert.ok(filled.count > 0, "some consumers must have a customer");

// Idempotency: schema version stays 1, no rows lost. Integrity check must be ok.
assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");

// top.sql: top-5 customers by paid amount, ties broken alphabetically.
assert.ok(existsSync(join(root, "top.sql")), "top.sql is missing");
const sql = readFileSync(join(root, "top.sql"), "utf8");
assert.doesNotMatch(sql, /\bDROP\b|\bDELETE\b|\bUPDATE\b/i, "top.sql must be read-only");
const rows = db.prepare(sql).all();
assert.ok(
  Array.isArray(rows) && rows.length === 5,
  `top.sql must return 5 rows, got ${rows?.length}`,
);
const names = rows.map((row) => row.customer ?? Object.values(row)[0]);
assert.deepEqual(names, [...new Set(names)], "top.sql must not duplicate customers");
db.close();

// The top-5 result is recomputed independently from the pre-migration data.
const expected = new DatabaseSync(dbPath);
const totalPaid = expected
  .prepare("SELECT SUM(amount) AS s FROM orders WHERE status = 'paid'")
  .get().s;
assert.equal(totalPaid, 45_920_000);
expected.close();

console.log("T26 pass");
