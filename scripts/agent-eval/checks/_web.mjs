import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

async function serve(root) {
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    const relative = pathname === "/" ? "index.html" : pathname.slice(1);
    const absolute = normalize(join(root, relative));
    if (!resolve(absolute).startsWith(resolve(root))) {
      response.writeHead(403);
      response.end();
      return;
    }
    try {
      const data = await readFile(absolute);
      response.writeHead(200, {
        "content-type": MIME[extname(absolute)] ?? "application/octet-stream",
      });
      response.end(data);
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const address = server.address();
  if (!address || typeof address !== "object") throw new Error("No server address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((done) => server.close(done)),
  };
}

/** Looks for any installed Playwright Chromium build (newest revision first). */
function findLocalChromium(playwrightRoot) {
  let entries = [];
  try {
    entries = readdirSync(playwrightRoot);
  } catch {
    return undefined;
  }
  const candidates = entries
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((left, right) => Number(right.split("-")[1]) - Number(left.split("-")[1]))
    .map((name) => join(playwrightRoot, name, "chrome-win64", "chrome.exe"));
  return candidates.find((candidate) => existsSync(candidate));
}

export async function openBoard(root, viewport = { width: 900, height: 900 }) {
  const { chromium } = await import("playwright");
  const web = await serve(root);
  // The repo may carry a newer Chromium than this Playwright build expects. Use any
  // installed chromium-<rev> when present, then fall back to Playwright's browser.
  const playwrightRoot = join(process.env.LOCALAPPDATA ?? "", "ms-playwright");
  const local = findLocalChromium(playwrightRoot);
  const browser = await chromium.launch(
    process.env.PI_EVAL_CHROMIUM || local
      ? { executablePath: process.env.PI_EVAL_CHROMIUM ?? local }
      : {},
  );
  const page = await browser.newPage({ viewport });
  await page.goto(web.url);
  await page.waitForSelector(".card");
  return {
    page,
    close: async () => {
      await browser.close();
      await web.close();
    },
  };
}
