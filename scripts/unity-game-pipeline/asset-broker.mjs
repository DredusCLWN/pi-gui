#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";
import { loadManifest, upsertAsset } from "./asset-manifest.mjs";

const API_HEADERS = { "user-agent": "pi-gui-game-pipeline/1" };
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

function insideProject(projectRoot, target, label) {
  const root = resolve(projectRoot);
  const abs = resolve(root, target);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`${label} escapes project root: ${target}`);
  }
  return abs;
}

function normalizeSearchKind(source, kind) {
  const value = String(kind ?? "").toLowerCase();
  if (source === "polyhaven") {
    if (value === "models") return "models";
    if (["textures", "texture", "materials", "material"].includes(value)) return "textures";
    if (["hdris", "hdri"].includes(value)) return "hdris";
  }
  if (source === "ambientcg" && ["materials", "material", "textures", "texture"].includes(value)) {
    return "Material";
  }
  if (source === "sketchfab" && value === "models") return "models";
  throw new Error(`Unsupported ${source} kind: ${kind}`);
}

function normalizeFetchKind(source, kind) {
  const value = String(kind ?? "").toLowerCase();
  if (source === "polyhaven" && ["material", "materials", "texture", "textures"].includes(value)) {
    return value.startsWith("material") ? "material" : "texture";
  }
  if (source === "ambientcg" && ["material", "materials", "texture", "textures"].includes(value)) {
    return "material";
  }
  if (source === "sketchfab" && value === "model") return "model";
  throw new Error(`Unsupported ${source} kind: ${kind}`);
}

function textMatches(entry, query) {
  const haystack = [
    entry.id ?? entry.assetId ?? "",
    entry.name ?? entry.displayName ?? "",
    ...(entry.tags ?? []),
    ...(entry.categories ?? []),
    entry.description ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

export function extractZipEntry(zip, matcher, maxBytes) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ambientCG archive is not a readable ZIP");
  const entries = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16);
  for (let i = 0; i < entries; i += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error("invalid ZIP central directory");
    const method = zip.readUInt16LE(offset + 10);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const uncompressedSize = zip.readUInt32LE(offset + 24);
    const nameLen = zip.readUInt16LE(offset + 28);
    const extraLen = zip.readUInt16LE(offset + 30);
    const commentLen = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString("utf8", offset + 46, offset + 46 + nameLen);
    if (matcher(name)) {
      if (uncompressedSize > maxBytes) throw new Error(`ZIP entry too large: ${name}`);
      const localNameLen = zip.readUInt16LE(localOffset + 26);
      const localExtraLen = zip.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const compressed = zip.subarray(dataStart, dataStart + compressedSize);
      let data;
      if (method === 0) data = Buffer.from(compressed);
      else if (method === 8) data = inflateRawSync(compressed, { maxOutputLength: maxBytes });
      else throw new Error(`unsupported ZIP compression method ${method}`);
      if (data.length > maxBytes) throw new Error(`ZIP entry too large: ${name}`);
      return { name, data };
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error("ambientCG archive does not contain the expected Color map");
}

export function createAssetBroker(options = {}) {
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const env = options.env ?? process.env;
  const maxBytes = options.maxBytes ?? 64 * 1024 * 1024;

  async function fetchResponse(url, init) {
    const response = await fetchImpl(url, { headers: API_HEADERS, ...init });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response;
  }

  async function fetchJson(url, init) {
    return (await fetchResponse(url, init)).json();
  }

  async function download(url, init) {
    const response = await fetchResponse(url, init);
    const length = Number(response.headers?.get?.("content-length") ?? 0);
    if (length > maxBytes) throw new Error(`download exceeds ${maxBytes} bytes: ${url}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) throw new Error(`empty download: ${url}`);
    if (buffer.length > maxBytes) throw new Error(`download exceeds ${maxBytes} bytes: ${url}`);
    return buffer;
  }

  async function search({ source, kind, query, limit = 10 }) {
    const count = Math.max(1, Math.min(100, Number(limit) || 10));
    const text = String(query ?? "").trim();
    if (source === "polyhaven") {
      const type = normalizeSearchKind(source, kind);
      const data = await fetchJson(`https://api.polyhaven.com/assets?t=${type}`);
      return Object.entries(data)
        .map(([id, entry]) => ({ id, ...entry }))
        .filter((entry) => textMatches(entry, text))
        .slice(0, count)
        .map((entry) => ({
          id: entry.id,
          name: entry.name ?? entry.id,
          source: "polyhaven",
          kind: type,
          license: "CC0-1.0",
          tags: entry.tags ?? [],
          authors: entry.authors ?? {},
          previewUrl: entry.thumbnail_url ?? null,
          polycount: entry.polycount ?? null,
        }));
    }
    if (source === "ambientcg") {
      normalizeSearchKind(source, kind);
      const url = `https://ambientcg.com/api/v2/full_json?type=Material&q=${encodeURIComponent(text)}&limit=${count}&include=downloadData`;
      const data = await fetchJson(url);
      return (data.foundAssets ?? []).slice(0, count).map((entry) => ({
        id: entry.assetId,
        name: entry.displayName ?? entry.assetId,
        source: "ambientcg",
        kind: "material",
        license: "CC0-1.0",
        tags: entry.tags ?? [],
        previewUrl: null,
      }));
    }
    if (source === "sketchfab") {
      normalizeSearchKind(source, kind);
      const url = `https://api.sketchfab.com/v3/search?type=models&downloadable=true&license=cc0&q=${encodeURIComponent(text)}&count=${count}`;
      const data = await fetchJson(url);
      return (data.results ?? [])
        .filter((entry) => /CC0/i.test(entry.license?.label ?? ""))
        .slice(0, count)
        .map((entry) => ({
          id: entry.uid,
          name: entry.name ?? entry.uid,
          source: "sketchfab",
          kind: "models",
          license: "CC0-1.0",
          tags: [],
          faceCount: entry.faceCount ?? null,
          previewUrl: entry.thumbnailUrl ?? null,
          viewerUrl: entry.viewerUrl ?? null,
        }));
    }
    throw new Error(`Unsupported source: ${source}`);
  }

  async function fetchAsset({
    source,
    kind,
    id,
    dest,
    manifestPath,
    projectRoot,
    map,
    resolution = "1k",
    format = "jpg",
    attribute = "1K-JPG",
  }) {
    if (!["polyhaven", "ambientcg", "sketchfab"].includes(source)) {
      throw new Error(`Unsupported source: ${source}`);
    }
    const entryKind = normalizeFetchKind(source, kind);
    if (typeof id !== "string" || !SAFE_ID.test(id)) throw new Error(`Invalid asset id: ${id}`);
    if (!projectRoot) throw new Error("projectRoot is required");
    if (!dest) throw new Error("dest is required");
    const destDir = insideProject(projectRoot, dest, "dest");
    const destRel = relative(resolve(projectRoot), destDir).replaceAll("\\", "/");
    if (!destRel.startsWith("Assets") && destRel !== "Assets")
      throw new Error("dest must be under Assets/");
    if (!manifestPath) throw new Error("manifestPath is required");

    let downloaded;
    let entry;

    if (source === "polyhaven") {
      if (entryKind === "model")
        throw new Error(
          "Poly Haven model fetch is not supported in this slice; search it and use Sculpta for approved custom models",
        );
      const info = await fetchJson(`https://api.polyhaven.com/info/${id}`);
      const files = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const mapName = map ?? "Diffuse";
      const mapNode = files?.[mapName]?.[resolution];
      const fileNode = mapNode?.[format] ?? mapNode?.jpg ?? mapNode?.png;
      if (!fileNode?.url)
        throw new Error(`Poly Haven map not found: ${id}/${mapName}/${resolution}/${format}`);
      const filename = `${id}_${mapName}_${resolution}.${format}`;
      const buffer = await download(fileNode.url);
      downloaded = { filename, buffer, url: fileNode.url };
      const authors = Object.entries(info?.authors ?? {})
        .map(([name, role]) => `${name} (${role})`)
        .join(", ");
      entry = {
        id: `${entryKind}/${id}`,
        kind: entryKind,
        path: `${destRel}/${filename}`,
        source: { type: "downloaded", provider: "polyhaven", url: fileNode.url },
        license: { spdx: "CC0-1.0", author: authors || "Poly Haven", attribution: "" },
        title: info?.name ?? id,
        map: mapName,
        resolution,
      };
    } else if (source === "ambientcg") {
      const detail = await fetchJson(
        `https://ambientcg.com/api/v2/full_json?id=${id}&include=downloadData`,
      );
      const asset = detail?.foundAssets?.[0] ?? detail;
      const downloads =
        asset?.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads ?? [];
      const picked =
        downloads.find((item) => item.attribute === attribute) ??
        downloads.find((item) => /1K-JPG/i.test(item.attribute ?? "")) ??
        downloads[0];
      if (!picked?.downloadLink) throw new Error(`ambientCG download not found for ${id}`);
      const archive = await download(picked.downloadLink);
      const extracted = extractZipEntry(
        archive,
        (name) => /_Color\.(jpg|jpeg|png)$/i.test(name),
        maxBytes,
      );
      const filename = basename(extracted.name).replace(/[^A-Za-z0-9._-]/g, "_");
      downloaded = { filename, buffer: extracted.data, url: picked.downloadLink };
      entry = {
        id: `${entryKind}/${id}`,
        kind: entryKind,
        path: `${destRel}/${filename}`,
        source: { type: "downloaded", provider: "ambientcg", url: picked.downloadLink },
        license: { spdx: "CC0-1.0", author: "ambientCG", attribution: "" },
        title: asset?.displayName ?? id,
        archive: picked.fileName ?? null,
      };
    } else {
      if (!env.SKETCHFAB_API_TOKEN) {
        throw new Error(
          "Sketchfab download requires SKETCHFAB_API_TOKEN in the process environment",
        );
      }
      const token = env.SKETCHFAB_API_TOKEN;
      const detailResponse = await fetchResponse(`https://api.sketchfab.com/v3/models/${id}`, {
        headers: { ...API_HEADERS, Authorization: `Bearer ${token}` },
      });
      const detail = await detailResponse.json();
      const licenseLabel = detail?.license?.label ?? "";
      if (!/CC0/i.test(licenseLabel))
        throw new Error(`Sketchfab asset is not CC0: ${licenseLabel}`);
      const data = await fetchJson(`https://api.sketchfab.com/v3/models/${id}/download`, {
        headers: { ...API_HEADERS, Authorization: `Bearer ${token}` },
      });
      if (!data?.url) throw new Error("Sketchfab download URL is missing");
      const filename = `${id}.glb`;
      downloaded = { filename, buffer: await download(data.url), url: data.url };
      entry = {
        id: `model/${id}`,
        kind: "model",
        path: `${destRel}/${filename}`,
        source: { type: "downloaded", provider: "sketchfab", url: data.url },
        license: {
          spdx: "CC0-1.0",
          author: detail?.user?.displayName ?? "Sketchfab",
          attribution: "",
        },
        title: detail?.name ?? id,
        preview: undefined,
      };
    }

    mkdirSync(destDir, { recursive: true });
    const outputPath = insideProject(
      projectRoot,
      `${destRel}/${downloaded.filename}`,
      "asset target",
    );
    const finalDir = resolve(outputPath, "..");
    mkdirSync(finalDir, { recursive: true });
    writeFileSync(outputPath, downloaded.buffer);
    const sha256 = createHash("sha256").update(downloaded.buffer).digest("hex");
    entry.path = relative(resolve(projectRoot), outputPath).replaceAll("\\", "/");
    entry.sha256 = sha256;
    entry.bytes = downloaded.buffer.length;
    delete entry.preview;

    let manifest;
    if (existsSync(manifestPath)) {
      manifest = loadManifest(manifestPath);
    } else {
      mkdirSync(dirname(resolve(manifestPath)), { recursive: true });
      manifest = { version: 1, assets: [] };
    }
    const previous = manifest.assets.find((item) => item.id === entry.id);
    if (previous && previous.sha256 !== entry.sha256) {
      throw new Error(`Asset id conflict for ${entry.id}: existing file hash differs`);
    }
    upsertAsset(manifest, entry);
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    return { entry, filePath: outputPath };
  }

  return { search, fetch: fetchAsset };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`missing value for ${key}`);
    out[key.slice(2)] = value;
    i += 1;
  }
  return out;
}

function boolFlag(argv, name) {
  return argv.includes(`--${name}`);
}

export async function runCli(argv) {
  const command = argv[0];
  const args = parseArgs(argv.slice(1));
  const broker = createAssetBroker();
  if (command === "search") {
    const results = await broker.search({
      source: args.source,
      kind: args.kind,
      query: args.query ?? "",
      limit: args.limit ? Number(args.limit) : 10,
    });
    for (const result of results) console.log(JSON.stringify(result));
    return results.length > 0 ? 0 : 2;
  }
  if (command === "fetch") {
    const result = await broker.fetch({
      source: args.source,
      kind: args.kind,
      id: args.id,
      dest: args.dest,
      manifestPath: args.manifest,
      projectRoot: args.project ?? process.cwd(),
      map: args.map,
      resolution: args.resolution,
      format: args.format,
      attribute: args.attribute,
    });
    console.log(JSON.stringify(result.entry));
    return 0;
  }
  throw new Error("Usage: asset-broker.mjs search|fetch [options]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runCli(process.argv.slice(2));
  } catch (error) {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
