import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { listSearchableProjectFiles } from "./project-search-files.js";

/** Source metadata only; unknown coverage fails closed. No file bodies or secrets enter context. */
export async function workspaceSourceFingerprint(root: string): Promise<string | undefined> {
  try {
    const listing = await listSearchableProjectFiles(root);
    if (listing.truncated || listing.paths.length > 4000) return undefined;
    const hash = createHash("sha256");
    for (let start = 0; start < listing.paths.length; start += 32) {
      const rows = await Promise.all(
        listing.paths.slice(start, start + 32).map(async (path) => {
          const info = await stat(join(root, path), { bigint: true });
          return `${path}\0${info.size}\0${info.mtimeNs}\0${info.ctimeNs}\n`;
        }),
      );
      for (const row of rows) hash.update(row);
    }
    return hash.digest("hex");
  } catch {
    return undefined;
  }
}
