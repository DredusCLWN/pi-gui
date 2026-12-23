#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadManifest } from "./asset-manifest.mjs";
import { collectUiSourceText } from "./check-ui-contract.mjs";
import {
  resolveBuildDir,
  startActionSelectors,
  startPreviewServer,
  stopPreviewServer,
} from "./game-browser-common.mjs";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) args[key.slice(2)] = true;
    else {
      args[key.slice(2)] = value;
      i += 1;
    }
  }
  return args;
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectRoot = resolve(args.project ?? ".");
  const contractsPath = join(projectRoot, "GameDesign/contracts.json");
  const stylePath = join(projectRoot, "GameDesign/style-bible.json");
  const manifestPath = join(projectRoot, "GameDesign/asset-manifest.json");
  if (!existsSync(contractsPath) || !existsSync(stylePath) || !existsSync(manifestPath)) {
    throw new Error(
      "GameDesign/contracts.json, style-bible.json and asset-manifest.json are required",
    );
  }
  const contracts = JSON.parse(readFileSync(contractsPath, "utf8"));
  const style = JSON.parse(readFileSync(stylePath, "utf8"));
  const manifest = loadManifest(manifestPath);
  const buildDir = resolveBuildDir(projectRoot, contracts);
  if (!buildDir || !existsSync(join(buildDir, "index.html"))) {
    throw new Error("dist/index.html is required; run `npm run build` first");
  }
  const failures = [];
  const checks = [];
  let chromium;
  try {
    ({ chromium } = await import("@playwright/test"));
  } catch (error) {
    throw new Error(`@playwright/test is required for game:verify: ${error.message}`);
  }
  const { child, url } = await startPreviewServer(projectRoot, 4178);
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const consoleErrors = [];
    const requestFailures = [];
    const responses = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("requestfailed", (request) => {
      if (!request.url().endsWith("/favicon.ico"))
        requestFailures.push(`${request.method()} ${request.url()}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 200 && response.status() < 300) responses.push(response.url());
      else if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
        requestFailures.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.addInitScript(() => {
      window.__gameAudioContexts = 0;
      const Original = window.AudioContext;
      if (Original) {
        window.AudioContext = new Proxy(Original, {
          construct(target, argArray) {
            window.__gameAudioContexts += 1;
            return Reflect.construct(target, argArray);
          },
        });
      }
    });
    await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    await page.waitForFunction(
      () => document.body?.dataset?.ready === "true" || Boolean(document.querySelector("canvas")),
      { timeout: 20_000 },
    );
    await page.waitForTimeout(500);
    await page.evaluate(() => document.fonts?.ready);

    const readPhase = () =>
      page.evaluate(
        () =>
          document.body?.dataset?.phase ??
          document.body?.dataset?.screen ??
          window.__gameDiagnostics?.snapshot?.()?.phase ??
          "",
      );
    const states = Array.isArray(contracts.gameplay?.states) ? contracts.gameplay.states : [];
    const initialPhase = await readPhase();
    if (states.includes("menu") && initialPhase !== "menu") {
      failures.push(
        `initial phase must be "menu" for declared states; got "${initialPhase || "(none)"}" (expose body[data-phase])`,
      );
    } else {
      checks.push(`initial phase: ${initialPhase || "n/a"}`);
    }
    const initialText = await page.evaluate(() => document.body?.innerText ?? "");
    for (const text of contracts.copy?.requiredStrings?.menu ?? []) {
      if (!initialText.includes(text))
        failures.push(`menu copy missing from rendered DOM: "${text}"`);
    }
    const title = await page.title();
    if (
      nonEmpty(contracts.copy?.title) &&
      !initialText.includes(contracts.copy.title) &&
      !title.includes(contracts.copy.title)
    ) {
      failures.push(`copy.title "${contracts.copy.title}" is not rendered in page title/body`);
    }

    let startActionFound = false;
    for (const selector of startActionSelectors()) {
      const locator = page.locator(selector).first();
      if ((await locator.count()) > 0 && (await locator.isVisible().catch(() => false))) {
        await locator.click();
        startActionFound = true;
        break;
      }
    }
    if (!startActionFound)
      failures.push(
        "start action not found (expected [data-testid=start], #start-button, or #menu button)",
      );
    await page.waitForTimeout(600);
    const playingPhase = await readPhase();
    if (states.includes("playing") && playingPhase !== "playing") {
      failures.push(`after start expected phase "playing"; got "${playingPhase || "(none)"}"`);
    } else {
      checks.push(`phase after start: ${playingPhase || "n/a"}`);
    }
    const playingText = await page.evaluate(() => document.body?.innerText ?? "");
    for (const text of contracts.copy?.requiredStrings?.controls ?? []) {
      if (!playingText.includes(text))
        failures.push(`controls copy missing from rendered DOM after start: "${text}"`);
    }
    for (const banned of ["{{TITLE}}", ...(contracts.copy?.forbidden ?? [])]) {
      if (
        nonEmpty(banned) &&
        `${initialText}\n${playingText}`.toLowerCase().includes(banned.toLowerCase())
      ) {
        failures.push(`forbidden copy string visible in DOM: "${banned}"`);
      }
    }
    if (`${initialText}\n${playingText}`.includes("\uFFFD"))
      failures.push("DOM text contains replacement characters (tofu/mojibake)");

    const fontAsset = manifest.assets.find((asset) => asset.id === style.uiContract?.fontAsset);
    const iconAssets = manifest.assets.filter(
      (asset) =>
        asset.source?.type === "downloaded" && (asset.kind === "icon" || asset.kind === "ui"),
    );
    const fontFile = fontAsset?.path ? basename(fontAsset.path) : "";
    if (!fontFile || !responses.some((responseUrl) => responseUrl.includes(fontFile))) {
      failures.push(`downloaded font ${fontFile || "(missing)"} was not loaded by the page`);
    } else checks.push(`font loaded: ${fontFile}`);
    const iconLoaded =
      iconAssets.some(
        (asset) =>
          asset.path && responses.some((responseUrl) => responseUrl.includes(basename(asset.path))),
      ) ||
      (await page.evaluate(() =>
        [...document.images].some(
          (img) => img.complete && img.naturalWidth > 0 && /assets\//.test(img.src),
        ),
      ));
    if (!iconLoaded) failures.push("downloaded icon/UI asset was not loaded by the page");
    else checks.push("icon asset loaded");

    if (consoleErrors.length) failures.push(`console/page errors: ${consoleErrors.join(" | ")}`);
    if (requestFailures.length) failures.push(`failed requests: ${requestFailures.join(" | ")}`);

    const cueCount = Array.isArray(contracts.audio?.cues) ? contracts.audio.cues.length : 0;
    if (cueCount > 0 && contracts.audio?.autoplayUnlock !== false) {
      const audioContexts = await page.evaluate(() => window.__gameAudioContexts ?? 0);
      if (!(audioContexts > 0))
        failures.push("AudioContext was not created after the start gesture");
      else checks.push(`AudioContext created after gesture: ${audioContexts}`);
    }

    await page.keyboard.press("Tab");
    const focusTag = await page.evaluate(() => document.activeElement?.tagName ?? "NONE");
    if (focusTag === "BODY" || focusTag === "NONE")
      failures.push("Tab did not move focus to an interactive element");
    else checks.push(`focus after Tab: ${focusTag}`);
    await page.keyboard.press("Escape");

    for (const viewport of contracts.controls?.viewports ?? []) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(250);
      const layout = await page.evaluate((minTarget) => {
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
        const overflowY = document.documentElement.scrollHeight > window.innerHeight + 1;
        const smallTargets = [];
        for (const el of document.querySelectorAll("button, [role=button], a")) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.width < minTarget - 1 || rect.height < minTarget - 1) {
            smallTargets.push(
              `${el.tagName.toLowerCase()} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
            );
          }
        }
        return { overflowX, overflowY, smallTargets };
      }, contracts.controls?.touchTargetPx ?? 44);
      if (layout.overflowX || layout.overflowY) {
        failures.push(`viewport ${viewport.width}x${viewport.height} overflows the page`);
      }
      if (layout.smallTargets.length) {
        failures.push(
          `viewport ${viewport.width}x${viewport.height}: touch targets below ${contracts.controls?.touchTargetPx ?? 44}px: ${layout.smallTargets.slice(0, 4).join(", ")}`,
        );
      }
      checks.push(
        `viewport ${viewport.width}x${viewport.height}: no overflow, ${layout.smallTargets.length} small targets`,
      );
    }

    const report = {
      ok: failures.length === 0,
      generatedAt: new Date().toISOString(),
      browser: "Chromium",
      checks,
      failures,
      sourceScanned: collectUiSourceText(projectRoot).length > 0,
    };
    writeFileSync(
      join(projectRoot, "GameDesign/verify-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8",
    );
    if (failures.length) {
      for (const failure of failures) console.error(`ERROR: ${failure}`);
      process.exitCode = 1;
      return;
    }
    console.log(`OK: contract verification passed (${checks.length} checks)`);
  } finally {
    await browser?.close().catch(() => {});
    stopPreviewServer(child);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
