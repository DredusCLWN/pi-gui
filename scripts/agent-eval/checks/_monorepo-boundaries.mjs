/**
 * Layer boundaries for the mini monorepo. The grader parses imports and enforces:
 * - a layer may import only from itself or from a layer it is allowed to depend on:
 *   driver <- main <- preload <- renderer (a lower layer never imports a higher one);
 * - renderer and preload must not import Node built-ins (`node:*` or bare `fs`, `path`, ...);
 * - the only renderer entry to the outside world is the preload bridge object.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

export const ALLOWED = {
  driver: ["driver"],
  main: ["driver", "main"],
  preload: ["preload"],
  renderer: ["renderer"],
};

const NODE_BUILTINS = new Set([
  "fs",
  "path",
  "os",
  "child_process",
  "net",
  "http",
  "https",
  "crypto",
  "worker_threads",
  "process",
]);

function layerOf(relativePath) {
  const normalized = relativePath.replace(/\\/g, "/");
  if (normalized.startsWith("packages/driver/src/")) return "driver";
  if (normalized.startsWith("apps/desktop/electron/")) return "main";
  if (normalized.startsWith("apps/desktop/preload/")) return "preload";
  if (normalized.startsWith("apps/desktop/renderer/")) return "renderer";
  return undefined;
}

function importsOf(source) {
  const specifiers = [];
  const staticImport = /\bimport\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicImport = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const pattern of [staticImport, dynamicImport]) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) specifiers.push(match[1]);
    }
  }
  return specifiers;
}

export function checkLayerImports(layer, specifiers, filePath) {
  const issues = [];
  for (const specifier of specifiers) {
    if (specifier.startsWith("node:") || NODE_BUILTINS.has(specifier)) {
      if (layer === "renderer" || layer === "preload" || layer === "main")
        issues.push(`${filePath}: ${layer} must not import Node built-in "${specifier}"`);
      continue;
    }
    if (!specifier.startsWith(".")) continue;
    const target = resolve(dirname(filePath), specifier);
    const rel = relative(process.cwd(), target).replace(/\\/g, "/");
    const targetLayer =
      layerOf(rel) ?? layerOf(`${rel}/index.js`) ?? layerOf(rel.split("/").slice(0, 4).join("/"));
    if (!targetLayer) continue;
    if (!ALLOWED[layer].includes(targetLayer))
      issues.push(`${filePath}: ${layer} must not import ${targetLayer} (${specifier})`);
  }
  return issues;
}

export function checkTree(root, allowed = ALLOWED) {
  const issues = [];
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) visit(full);
      else if (name.endsWith(".js")) {
        const source = readFileSync(full, "utf8");
        const rel = relative(root, full).replace(/\\/g, "/");
        const layer = layerOf(rel);
        if (!layer) continue;
        for (const specifier of importsOf(source)) {
          if (specifier.startsWith("node:") || NODE_BUILTINS.has(specifier)) {
            if (layer !== "driver")
              issues.push(`${rel}: ${layer} must not import Node built-in "${specifier}"`);
            continue;
          }
          if (!specifier.startsWith(".")) continue;
          const target = resolve(dirname(full), specifier).replace(/\\/g, "/");
          const targetRel = target.slice(resolve(root).replace(/\\/g, "/").length + 1);
          const targetLayer =
            layerOf(targetRel) ??
            (targetRel.includes("/packages/driver/src") ? "driver" : undefined);
          if (!targetLayer) continue;
          if (!(allowed[layer] ?? []).includes(targetLayer))
            issues.push(`${rel}: ${layer} must not import ${targetLayer} (${specifier})`);
        }
      }
    }
  };
  visit(root);
  return issues;
}
