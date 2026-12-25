#!/usr/bin/env node
// Fast, key-free reference image fetcher for the tideforge-reference skill.
// Runs a general web image search (Yandex Images, no API key), downloads 3-6
// mid-size preview images in parallel and writes sources.txt with titles/pages.
// Usage: node scripts/fetch-refs.mjs "<subject>" [--name slug] [--n 6] [--out DIR]

import * as fs from "node:fs";
import * as path from "node:path";

const HELP = `Usage: node scripts/fetch-refs.mjs "<subject>" [options]

Searches the web for top images of the subject and downloads 3-6 of them to
/tmp/tideforge-refs/<name>/ (never into the repo).

Options:
  --name SLUG   Folder name under /tmp/tideforge-refs/ (default: slug of subject)
  --n N         Number of images, 1-12 (default: 6)
  --out DIR     Exact output folder (overrides --name)
  --help        Show this help

Example:
  node scripts/fetch-refs.mjs "storm lantern" --name lantern --n 6
`;

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const EXT_BY_TYPE = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function parseArgs(argv) {
  const opts = { words: [], name: "", n: 6, out: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--name") opts.name = argv[++i] ?? "";
    else if (a === "--n") opts.n = Number(argv[++i]);
    else if (a === "--out") opts.out = argv[++i] ?? "";
    else if (a.startsWith("--")) throw new Error(`unknown option ${a} (try --help)`);
    else opts.words.push(a);
  }
  return opts;
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "refs";
}

function fetchWithTimeout(url, ms, extraHeaders = {}) {
  return fetch(url, {
    headers: { "user-agent": UA, ...extraHeaders },
    signal: AbortSignal.timeout(ms),
    redirect: "follow",
  });
}

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function collectItems(node, out, depth = 0) {
  if (!node || typeof node !== "object" || depth > 8) return;
  if (Array.isArray(node)) {
    for (const v of node) collectItems(v, out, depth + 1);
    return;
  }
  if (typeof node.origUrl === "string" || (node.image && node.snippet)) out.push(node);
  for (const v of Object.values(node)) collectItems(v, out, depth + 1);
}

async function searchWeb(query) {
  const url =
    "https://yandex.com/images/search?" + new URLSearchParams({ text: query, lr: "87" }).toString();
  const res = await fetchWithTimeout(url, 20000, { "accept-language": "en-US,en;q=0.9" });
  if (!res.ok) throw new Error(`image search HTTP ${res.status}`);
  const html = await res.text();
  const items = [];
  for (const m of html.matchAll(/data-state="([^"]*)"/g)) {
    if (!m[1].includes("origUrl")) continue;
    try {
      collectItems(JSON.parse(decodeEntities(m[1])), items);
    } catch {
      // Ignore state blobs that are not plain JSON.
    }
  }
  if (items.length) return items;
  if (/captcha|not a robot/i.test(html)) throw new Error("image search asked for a captcha");
  throw new Error("no image results on the page");
}

function resultSize(item) {
  const w = Number(item.origWidth || item.width) || 0;
  const h = Number(item.origHeight || item.height) || 0;
  return { w, h };
}

function pickResults(items, n) {
  const picked = [];
  const seen = new Set();
  for (const item of items) {
    if (!item || (!item.thumbnail && !item.origUrl && !item.image)) continue;
    const { w, h } = resultSize(item);
    if (w && h && (w / h < 0.35 || w / h > 2.8)) continue; // skip banners / panoramas
    const key = item.origUrl || item.docid || item.id || item.image;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    picked.push(item);
    if (picked.length >= n) break;
  }
  return picked;
}

function candidateUrls(item) {
  const pool = [...(item.viewerData?.preview || []), ...(item.viewerData?.dups || [])].filter(
    (p) => p && p.url && p.w && p.h,
  );
  const mid = pool
    .filter((p) => {
      const max = Math.max(p.w, p.h);
      return max >= 480 && max <= 1200;
    })
    .sort((a, b) => (a.fileSizeInBytes || 0) - (b.fileSizeInBytes || 0));
  const urls = [];
  if (mid[0]) urls.push(mid[0].url);
  if (item.origUrl) urls.push(item.origUrl);
  if (item.image) urls.push(item.image.startsWith("//") ? "https:" + item.image : item.image);
  return [...new Set(urls.filter(Boolean))];
}

async function downloadImage(url, ms = 8000) {
  const res = await fetchWithTimeout(url, ms, { referer: "https://yandex.com/" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/") || type === "image/svg+xml") {
    throw new Error(`not a bitmap image (${type || "unknown type"})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error(`file too small (${buf.length} B)`);
  const ext = EXT_BY_TYPE[type] || "jpg";
  return { buf, ext };
}

function sourceHost(item, downloadedUrl) {
  if (item.snippet?.domain) return item.snippet.domain;
  for (const u of [item.snippet?.url, item.origUrl, downloadedUrl]) {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      // try next URL
    }
  }
  return "unknown";
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`err ${err.message}`);
    console.error('Run `node scripts/fetch-refs.mjs --help` for usage.');
    return 2;
  }
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const query = opts.words.join(" ").trim();
  if (!query) {
    console.error('err missing subject: pass a search phrase, e.g. "storm lantern"');
    console.error('Run `node scripts/fetch-refs.mjs --help` for usage.');
    return 2;
  }
  if (!Number.isInteger(opts.n) || opts.n < 1 || opts.n > 12) {
    console.error(`err --n must be an integer 1..12, got ${opts.n}`);
    return 2;
  }
  const name = opts.name.trim() || slugify(query);
  const outDir = opts.out || path.join("/tmp/tideforge-refs", slugify(name));
  fs.mkdirSync(outDir, { recursive: true });

  let results;
  try {
    results = await searchWeb(query);
  } catch (err) {
    console.error(`err could not search the web for "${query}": ${err.message}`);
    console.error("next: use your browser/web-search image tools, or curl a known image URL into " + outDir);
    return 1;
  }

  const picked = pickResults(results, opts.n);
  if (picked.length === 0) {
    console.error(`err no image results for "${query}"`);
    console.error("next: try a shorter/different search phrase, or use your browser/web-search image tools");
    return 1;
  }

  const downloads = await Promise.all(
    picked.map(async (item, i) => {
      for (const url of candidateUrls(item)) {
        try {
          const img = await downloadImage(url);
          return { index: i, item, url, ...img };
        } catch {
          // Try the next candidate URL (preview → original → tiny search thumb).
        }
      }
      return null;
    }),
  );

  const ok = downloads.filter(Boolean);
  if (ok.length === 0) {
    console.error(`err found ${picked.length} results but every download failed`);
    console.error("next: use your browser/web-search image tools, or curl a known image URL into " + outDir);
    return 1;
  }

  // Remove stale refN.* files from an earlier run so the folder matches sources.txt.
  for (const old of fs.readdirSync(outDir)) {
    if (/^ref\d+\.(jpe?g|png|webp|gif)$/i.test(old)) fs.rmSync(path.join(outDir, old), { force: true });
  }

  const lines = [];
  const files = [];
  for (const [i, item] of ok.entries()) {
    const file = `ref${i + 1}.${item.ext}`;
    fs.writeFileSync(path.join(outDir, file), item.buf);
    files.push(file);
    lines.push(`${file} — ${item.item.snippet?.title || item.item.alt || "untitled"}`);
    lines.push(`  site: ${sourceHost(item.item, item.url)}`);
    lines.push(`  page: ${item.item.snippet?.url || item.item.origUrl || item.url}`);
  }
  fs.writeFileSync(path.join(outDir, "sources.txt"), lines.join("\n") + "\n");

  console.log(`ok ${files.length} reference image${files.length === 1 ? "" : "s"} → ${outDir}`);
  console.log(`  ${files.join(" ")} + sources.txt`);
  console.log("next: open every image, then write the REFERENCE block in the recipe");
  return 0;
}

process.exit(await main());
