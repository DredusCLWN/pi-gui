#!/usr/bin/env node
/**
 * Dev-only CLI for the offline harness-evolution loop:
 *   node scripts/agent-eval/harness-evolution/cli.mjs bundle --results <results.jsonl> --out <bundle.json>
 *   node scripts/agent-eval/harness-evolution/cli.mjs gate --baseline <base.jsonl> --candidate <cand.jsonl>
 *   node scripts/agent-eval/harness-evolution/cli.mjs prompt-gate --profiles <profiles.json>
 *   node scripts/agent-eval/harness-evolution/cli.mjs decomposition-gate --baseline <base.jsonl> --candidate <cand.jsonl>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildEvalBundle, proposerPrompt } from "./bundle.mjs";
import { crossModelPromptGate, decompositionGate, evolutionGate } from "./gates.mjs";

const USAGE = `Usage (dev-only, runs outside user sessions):
  cli.mjs bundle --results <results.jsonl> --out <bundle.json> [--max-bytes N] [--detail-chars N] [--prompt <file>]
  cli.mjs gate --baseline <base.jsonl> --candidate <candidate.jsonl> [--min-reps N] [--min-delta N] [--alpha N] [--min-pairs N] [--max-cost-ratio N] [--allow-dev]
  cli.mjs prompt-gate --profiles <profiles.json> [--min-models N] [--min-reps N] [--min-delta N] [--alpha N] [--allow-dev]
  cli.mjs decomposition-gate --baseline <base.jsonl> --candidate <candidate.jsonl> [--max-overhead N] [--min-reps N] [--min-delta N] [--alpha N] [--allow-dev]
  cli.mjs help
A harness rule is promoted only after held-out runs, >=3 reps and a significant paired delta;
full cost (raw + cache-weighted tokens) is always reported.`;

function parseArgs(argv) {
  const [command = "help", ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const raw = rest[index];
    if (!raw?.startsWith("--")) continue;
    const key = raw.slice(2);
    if (key === "allow-dev") {
      options.allowDev = true;
      continue;
    }
    const next = rest[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      options[key] = next;
      index += 1;
    } else options[key] = "1";
  }
  return { command, options };
}

function readRows(path) {
  if (!path) throw new Error("missing --baseline/--candidate/--results path");
  return readFileSync(resolve(path), "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

function numberOption(options, key) {
  if (options[key] === undefined) return undefined;
  const value = Number(options[key]);
  if (!Number.isFinite(value)) throw new Error(`--${key} must be a finite number`);
  return value;
}

function gateOptions(options) {
  const result = { requireHeldout: options.allowDev !== true };
  const minReps = numberOption(options, "min-reps");
  const minDelta = numberOption(options, "min-delta");
  const alpha = numberOption(options, "alpha");
  const minPairs = numberOption(options, "min-pairs");
  const maxCostRatio = numberOption(options, "max-cost-ratio");
  if (minReps !== undefined) result.minReps = minReps;
  if (minDelta !== undefined) result.minDelta = minDelta;
  if (alpha !== undefined) result.alpha = alpha;
  if (minPairs !== undefined) result.minPairs = minPairs;
  if (maxCostRatio !== undefined) result.maxCacheWeightedCostRatio = maxCostRatio;
  return result;
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2));
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exitCode = 1;
}

function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if (command === "help" || command === "--help" || command === "-h") {
    console.log(USAGE);
    return;
  }
  if (command === "bundle") {
    const rows = readRows(options.results);
    const maxBytes = numberOption(options, "max-bytes");
    const detailChars = numberOption(options, "detail-chars");
    const bundle = buildEvalBundle(rows, {
      ...(maxBytes !== undefined ? { maxBytes } : {}),
      ...(detailChars !== undefined ? { detailChars } : {}),
    });
    if (!options.out) return fail("bundle needs --out <bundle.json>");
    writeFileSync(resolve(options.out), JSON.stringify(bundle));
    if (options.prompt) writeFileSync(resolve(options.prompt), proposerPrompt(bundle));
    console.log(
      `bundle written to ${options.out}: rows=${bundle.rows.length} omitted=${bundle.omittedRows} redactions=${bundle.redactions} trimmed=${bundle.trimmed}`,
    );
    return;
  }
  if (command === "gate") {
    const result = evolutionGate({
      ...gateOptions(options),
      baselineRows: readRows(options.baseline),
      candidateRows: readRows(options.candidate),
    });
    printJson(result);
    if (!result.approved) process.exitCode = 1;
    return;
  }
  if (command === "prompt-gate") {
    if (!options.profiles) return fail("prompt-gate needs --profiles <profiles.json>");
    const profiles = JSON.parse(readFileSync(resolve(options.profiles), "utf8"));
    const minModels = numberOption(options, "min-models");
    const result = crossModelPromptGate(profiles, {
      ...gateOptions(options),
      ...(minModels !== undefined ? { minModels } : {}),
    });
    printJson(result);
    if (!result.approved) process.exitCode = 1;
    return;
  }
  if (command === "decomposition-gate") {
    const maxOverhead = numberOption(options, "max-overhead");
    const result = decompositionGate({
      ...gateOptions(options),
      ...(maxOverhead !== undefined ? { maxCacheWeightedOverhead: maxOverhead } : {}),
      baselineRows: readRows(options.baseline),
      candidateRows: readRows(options.candidate),
    });
    printJson(result);
    if (!result.enabled) process.exitCode = 1;
    return;
  }
  fail(`unknown command "${command}"\n${USAGE}`);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
