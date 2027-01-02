/**
 * Deterministic generator for the generator of the logs-jsonl fixture (T27).
 * Writes `access.log` (120 000 lines, some malformed) and `expected.json` with the
 * exact answer computed by an independent pipeline.
 *
 * Usage: node scripts/agent-eval/fixtures/logs-jsonl/generate.mjs <sandboxDir>
 */
import { createWriteStream, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = process.argv[2] ?? process.cwd();
const logPath = join(root, "access.log");
if (existsSync(logPath)) unlinkSync(logPath);

const ips = [
  "10.0.0.1",
  "10.0.0.2",
  "10.0.0.3",
  "192.168.1.10",
  "192.168.1.11",
  "172.16.0.5",
  "172.16.0.6",
  "172.16.0.7",
];
const statuses = [200, 200, 200, 201, 204, 301, 400, 401, 403, 404, 500];

const totals = new Map();
const bytesByStatus = new Map();
const ipCounts = new Map();
let valid = 0;
let invalid = 0;
const lines = 120_000;
const out = createWriteStream(logPath, { encoding: "utf8" });

const write = (chunk) => {
  if (!out.write(chunk)) return new Promise((resolve) => out.once("drain", resolve));
  return undefined;
};

for (let i = 0; i < lines; i += 1) {
  // Every 17th line is intentionally malformed (truncated JSON or garbage).
  if (i % 17 === 7) {
    invalid += 1;
    const bad = i % 34 === 7 ? `{"ip":"10.0.0.1","status":200,"bytes":` : `not-json line ${i}`;
    const pending = write(`${bad}\n`);
    if (pending) await pending;
    continue;
  }
  const ip = ips[(i * 13) % ips.length];
  const status = statuses[(i * 29) % statuses.length];
  const bytes = 128 + ((i * 9973) % 5000);
  const record = JSON.stringify({ ts: 1700000000 + i, ip, method: "GET", path: `/p/${i % 37}`, status, bytes });
  if (!/^\{"ts":\d+,"ip":"[^"]+","method":"GET","path":"\/p\/\d+","status":\d+,"bytes":\d+\}$/.test(record))
    throw new Error("generator produced an unexpected line");
  valid += 1;
  bytesByStatus.set(status, (bytesByStatus.get(status) ?? 0) + bytes);
  ipCounts.set(ip, (ipCounts.get(ip) ?? 0) + 1);
  const pending = write(`${record}\n`);
  if (pending) await pending;
}
await new Promise((resolve) => out.end(resolve));

// Top 3 IPs by count, ties by IP alphabetically.
const topIps = [...ipCounts.entries()]
  .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
  .slice(0, 3)
  .map(([ip, count]) => ({ ip, count }));
const bytesByStatusObject = Object.fromEntries(
  [...bytesByStatus.entries()].sort((left, right) => left[0] - right[0]).map(([k, v]) => [String(k), v]),
);
writeFileSync(
  process.env.PI_LOGS_EXPECTED ?? join(tmpdir(), `logs-expected-${process.pid}.json`),
  `${JSON.stringify({ valid, invalid, bytesByStatus: bytesByStatusObject, topIps })}\n`,
);
console.log(JSON.stringify({ logPath, valid, invalid, topIps }));
