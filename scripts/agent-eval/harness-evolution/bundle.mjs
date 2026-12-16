/**
 * Dev-only export of benchmark evidence for human review and an offline proposer agent.
 * Never imported by the desktop runtime. Rows are allowlisted, secrets/home paths redacted,
 * long text truncated, and the serialized bundle is bounded by maxBytes.
 */
import { Buffer } from "node:buffer";

const ROW_FIELDS = [
  "task",
  "stepId",
  "split",
  "model",
  "arm",
  "rep",
  "passed",
  "criteriaPassed",
  "criteriaTotal",
  "rawTokens",
  "cacheWeightedTokens",
  "input",
  "cacheRead",
  "cacheWrite",
  "output",
  "calls",
  "toolCalls",
  "toolErrors",
  "applied",
  "helped",
  "notesCount",
  "notesBytes",
  "wallMs",
  "harness",
  "status",
  "hung",
  "infraError",
  "detail",
  "stdoutTail",
  "toolNames",
  "trace",
];

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{10,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi,
  /\b(?:api[_-]?key|password|secret|token)\s*[:=]\s*["']?[^\s"',;]{6,}["']?/gi,
  /([A-Za-z]:\\Users\\)[^\\\s]+/g,
  /\/(?:Users|home)\/[^/\s]+/g,
];

/** Replace secret-like strings and user-specific home paths with a fixed marker. */
export function redactText(value) {
  if (typeof value !== "string" || !value)
    return { text: typeof value === "string" ? value : "", count: 0 };
  let text = value;
  let count = 0;
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (match, prefix) => {
      count += 1;
      if (typeof prefix === "string" && prefix) return `${prefix}<user>`;
      return "[redacted]";
    });
  }
  return { text, count };
}

function boundedText(value, limit, state) {
  if (value === undefined || value === null) return undefined;
  const raw = typeof value === "string" ? value : JSON.stringify(value);
  if (raw === undefined) return undefined;
  const redacted = redactText(raw);
  state.redactions += redacted.count;
  if (redacted.text.length <= limit) return redacted.text;
  state.truncated += 1;
  return `${redacted.text.slice(0, Math.max(0, limit - 24))}… [truncated ${redacted.text.length} chars]`;
}

function number(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function criteriaOf(row) {
  const total = number(row.criteriaTotal) > 0 ? number(row.criteriaTotal) : 1;
  const passed = Math.min(
    total,
    Math.max(0, number(row.criteriaPassed ?? (row.passed ? total : 0))),
  );
  return { passed, total };
}

function compactRow(row, detailLimit, state) {
  const compact = {};
  for (const field of ROW_FIELDS) {
    if (!(field in row) || row[field] === undefined) continue;
    if (field === "detail" || field === "stdoutTail") {
      const text = boundedText(row[field], detailLimit, state);
      if (text !== undefined) compact[field] = text;
    } else if (field === "trace") {
      if (Array.isArray(row.trace)) {
        compact.trace = row.trace
          .slice(0, 12)
          .map((entry) => boundedText(entry, detailLimit, state));
      } else {
        compact.trace = boundedText(row.trace, detailLimit, state);
      }
    } else if (field === "toolNames" && Array.isArray(row.toolNames)) {
      compact.toolNames = row.toolNames.slice(0, 24).map((name) => String(name).slice(0, 80));
    } else {
      compact[field] = row[field];
    }
  }
  return compact;
}

function summarize(rows) {
  const totals = {
    rows: rows.length,
    passed: 0,
    criteriaPassed: 0,
    criteriaTotal: 0,
    pooledRate: 0,
    accuracy: 0,
    rawTokens: 0,
    cacheWeightedTokens: 0,
    applied: 0,
    helped: 0,
  };
  for (const row of rows) {
    if (row.passed) totals.passed += 1;
    const criteria = criteriaOf(row);
    totals.criteriaPassed += criteria.passed;
    totals.criteriaTotal += criteria.total;
    totals.rawTokens += number(row.rawTokens ?? row.tokens);
    totals.cacheWeightedTokens += number(row.cacheWeightedTokens);
    totals.applied += number(row.applied);
    totals.helped += number(row.helped);
  }
  totals.accuracy = rows.length > 0 ? totals.passed / rows.length : 0;
  totals.pooledRate = totals.criteriaTotal > 0 ? totals.criteriaPassed / totals.criteriaTotal : 0;
  return totals;
}

/**
 * Build a compact bundle: allowlisted fields, bounded strings, redacted secrets, and a
 * serialized UTF-8 size not above maxBytes. When trimming is needed, traces/output/detail
 * are dropped first, then trailing rows are omitted and counted.
 */
export function buildEvalBundle(rows, options = {}) {
  if (!Array.isArray(rows) || rows.length === 0)
    throw new Error("bundle requires at least one result row.");
  const maxBytes = options.maxBytes ?? 65_536;
  const detailLimit = options.detailChars ?? 400;
  if (!Number.isInteger(maxBytes) || maxBytes < 256)
    throw new Error("maxBytes must be an integer of at least 256.");
  if (!Number.isInteger(detailLimit) || detailLimit < 32)
    throw new Error("detailChars must be an integer of at least 32.");
  const state = { redactions: 0, truncated: 0 };
  const compactRows = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    compactRows.push(compactRow(row, detailLimit, state));
  }
  const bundle = {
    version: 1,
    generatedAt: options.now ?? new Date().toISOString(),
    harnessVersion:
      typeof options.harnessVersion === "string"
        ? options.harnessVersion
        : [...new Set(rows.map((row) => row.harness).filter((value) => typeof value === "string"))]
            .slice(0, 4)
            .join(",") || "unknown",
    models: [...new Set(rows.map((row) => row.model).filter(Boolean))],
    arms: [...new Set(rows.map((row) => row.arm).filter(Boolean))],
    splits: rows.reduce((counts, row) => {
      const split = row.split ?? "unknown";
      counts[split] = (counts[split] ?? 0) + 1;
      return counts;
    }, {}),
    totals: summarize(rows),
    rows: compactRows,
    redactions: 0,
    truncated: 0,
    omittedRows: 0,
    trimmed: false,
  };
  const size = () => Buffer.byteLength(JSON.stringify(bundle), "utf8");
  for (const field of ["trace", "stdoutTail", "detail"]) {
    if (size() <= maxBytes) break;
    for (const row of bundle.rows) delete row[field];
    bundle.trimmed = true;
  }
  while (size() > maxBytes && bundle.rows.length > 1) {
    bundle.rows.pop();
    bundle.omittedRows += 1;
    bundle.trimmed = true;
  }
  bundle.redactions = state.redactions;
  bundle.truncated = state.truncated;
  if (size() > maxBytes)
    throw new Error(
      `bundle header exceeds maxBytes ${maxBytes}; increase --max-bytes or reduce input.`,
    );
  return bundle;
}

/** Bounded prompt for an offline proposer agent; run it outside user sessions. */
export function proposerPrompt(bundle, options = {}) {
  if (!bundle || typeof bundle !== "object") throw new Error("proposerPrompt needs a bundle.");
  const maxChars = options.maxChars ?? 120_000;
  if (!Number.isInteger(maxChars) || maxChars < 2000)
    throw new Error("maxChars must be an integer of at least 2000.");
  const json = JSON.stringify(bundle);
  const embedded =
    json.length <= maxChars - 1200 ? json : `${json.slice(0, maxChars - 1300)}… [truncated]`;
  return [
    "You are a dev-only harness proposer. You are not running inside a user session and must not edit runtime state.",
    "Input: a compact, redacted benchmark bundle with task outcomes, pooled criterion rates, tool/error counts, token cost and bounded details.",
    "Propose a small, reviewable patch to the harness (code gates, tool schemas, deterministic checks or prompt text).",
    "Prefer code/schema/deterministic gates over growing the system prompt. Do not propose model weight changes.",
    "Evaluate with dev + held-out splits, at least 3 reps and at least 2 models/profiles; a prompt change is general only if it promotes across profiles.",
    "Report expected effects and full cost (raw + cache-weighted tokens); a human reviews and commits the patch offline.",
    "Return: rationale, exact files/functions to change, risks, and the verification commands to run.",
    "",
    "Bundle:",
    embedded,
  ].join("\n");
}
