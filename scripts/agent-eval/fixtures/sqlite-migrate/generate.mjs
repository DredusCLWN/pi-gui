// Deterministic generator for the sqlite-migrate fixture (kept out of git blobs).
// Run: node scripts/agent-eval/fixtures/sqlite-migrate/generate.mjs
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Target dir: explicit sandbox arg, otherwise this fixture folder for manual runs.
const target = process.argv[2] ? process.argv[2] : here;
const dbPath = join(target, "orders.db");
mkdirSync(target, { recursive: true });
rmSync(dbPath, { force: true });

const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    status TEXT NOT NULL,
    amount INTEGER NOT NULL,
    legacy_customer TEXT
  );
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO meta (key, value) VALUES ('schema', '1');
`);

const statuses = ["new", "paid", "shipped", "cancelled"];
const customers = ["anna", "boris", "clara", "dmitry", "elena", "", "farid", "gita"];
const rows = 40_000;
const insert = db.prepare(
  "INSERT INTO orders (id, status, amount, legacy_customer) VALUES (?, ?, ?, ?)",
);
db.exec("BEGIN");
for (let i = 1; i <= rows; i += 1) {
  const status = statuses[i % statuses.length];
  const amount = 100 + ((i * 37) % 9000);
  // Customer rotates on the 4-row block, so every status (incl. paid) sees all
  // eight names. Using i directly would tie customer to status (only 2 paid names).
  const customer = customers[Math.floor(i / statuses.length) % customers.length];
  insert.run(i, status, amount, customer === "" && i % 3 !== 0 ? null : customer);
}
db.exec("COMMIT");

const totals = db
  .prepare(
    "SELECT COUNT(*) AS count, SUM(amount) AS totalSum, SUM(CASE WHEN status='paid' THEN amount ELSE 0 END) AS paidSum FROM orders",
  )
  .get();
db.close();
console.log(JSON.stringify({ dbPath, rows, ...totals }));
