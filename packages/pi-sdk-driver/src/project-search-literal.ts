import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { listSearchableProjectFiles } from "./project-search-files.js";
import type { SearchHit } from "./project-search-ranking.js";

/** Bounded literal recovery independent of index storage limits; never follows links. */
export async function searchProjectLiteral(root: string, query: string, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(5000);
  const bounded = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const listing = await listSearchableProjectFiles(root, bounded);
  const base = await realpath(root);
  const hits: SearchHit[] = [];
  let bytes = 0;
  let partial = listing.truncated;
  const needle = query.trim().toLowerCase();
  for (const path of listing.paths.slice(0, 20000)) {
    bounded.throwIfAborted();
    try {
      const absolute = join(base, path);
      const info = await lstat(absolute);
      if (!info.isFile() || info.isSymbolicLink() || info.nlink > 1) {
        partial = true;
        continue;
      }
      const rel = relative(base, await realpath(absolute));
      if (isAbsolute(rel) || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\"))
        continue;
      if (info.size > 2 * 1024 * 1024) {
        partial = true;
        continue;
      }
      if (bytes + info.size > 32 * 1024 * 1024) {
        partial = true;
        break;
      }
      bytes += info.size;
      const stream = createReadStream(absolute, { encoding: "utf8", signal: bounded });
      const lines = createInterface({ input: stream, crlfDelay: Infinity });
      let line = 0;
      try {
        for await (const text of lines) {
          bounded.throwIfAborted();
          line++;
          if (text.includes("\x00")) break;
          const position = text.toLowerCase().indexOf(needle);
          if (position < 0) continue;
          hits.push({
            path,
            startLine: line,
            endLine: line,
            line,
            section: "literal fallback",
            snippet: text.slice(Math.max(0, position - 60), position + 180),
            score: 1,
            matchedTerms: 1,
          });
          break;
        }
      } finally {
        lines.close();
        stream.destroy();
      }
    } catch {
      bounded.throwIfAborted();
      partial = true;
      continue;
    }
    if (hits.length >= 10) {
      partial = true;
      break;
    }
  }
  return { hits, partial: partial || listing.paths.length > 20000 };
}
