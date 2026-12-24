#!/usr/bin/env node
// Fast, key-free reference image fetcher for the tideforge-reference skill.
// Queries the Openverse API (no key needed), downloads 3-6 small reference
// photos in parallel and writes a sources.txt with title/author/license.
// Usage: node scripts/fetch-refs.mjs "<subject>" [--name slug] [--n 6] [--out DIR]

import * as fs from "node:fs";
import * as path from "node:path";

const HELP = `Usage: node scripts/fetch-refs.mjs "<subject>" [options]

Downloads 3-6 reference photos to /tmp/tideforge-refs/<name>/ (never into the repo).

Options:
  --name SLUG   Folder name under /tmp/tideforge-refs/ (default: slug of subject)
  --n N         Number of images, 1-12 (default: 6)
  --out DIR     Exact output folder (overrides --name)
  --help        Show this help

Example:
  node scripts/fetch-refs.mjs "storm lantern" --name lantern --n 6
`;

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

const EXT_BY_TYPE = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48) || "refs";
}

async function fetchWithTimeout(url, ms) {
  return fetch(url, {
    headers: { "user-agent": "tideforge-refs/0.1 (reference image fetch)" },
    signal: AbortSignal.timeout(ms),
    redirect: "follow",
  });
}

async function downloadImage(url, ms = 15000) {
  const res = await fetchWithTimeout(url, ms);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!type.startsWith("image/")) throw new Error(`not an image (${type || "unknown type"})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error(`file too small (${buf.length} B)`);
  const ext = EXT_BY_TYPE[type] || "jpg";
  return { buf, ext };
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
    console.error("err missing subject: pass a search phrase, e.g. \"storm lantern\"");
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

  const apiUrl =
    "https://api.openverse.org/v1/images/?" +
    new URLSearchParams({
      q: query,
      page_size: String(Math.min(20, Math.max(opts.n * 2, 8))),
      extension: "jpg",
      mature: "false",
    }).toString();

  let results;
  try {
    const res = await fetchWithTimeout(apiUrl, 20000);
    if (!res.ok) throw new Error(`Openverse API HTTP ${res.status}`);
    const data = await res.json();
    results = Array.isArray(data.results) ? data.results : [];
  } catch (err) {
    console.error(`err could not search Openverse for "${query}": ${err.message}`);
    console.error("next: use your browser/web-search image tools, or curl a known image URL into " + outDir);
    return 1;
  }

  const picked = [];
  const seen = new Set();
  for (const r of results) {
    if (!r || (!r.thumbnail && !r.url)) continue;
    const key = r.id || r.url || r.thumbnail;
    if (seen.has(key)) continue;
    const ratio = r.width && r.height ? r.width / r.height : 1;
    if (ratio < 0.35 || ratio > 2.8) continue; // skip banners / panoramas
    seen.add(key);
    picked.push(r);
    if (picked.length >= opts.n) break;
  }
  if (picked.length === 0) {
    console.error(`err no image results for "${query}"`);
    console.error("next: try a shorter/different search phrase, or use your browser/web-search image tools");
    return 1;
  }

  const downloads = await Promise.all(
    picked.map(async (r, i) => {
      for (const url of [r.thumbnail, r.url].filter(Boolean)) {
        try {
          const img = await downloadImage(url);
          return { index: i, r, ...img };
        } catch {
          // Try the next candidate URL (original after thumbnail).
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

  const lines = [];
  const files = [];
  for (const [i, item] of ok.entries()) {
    const file = `ref${i + 1}.${item.ext}`;
    fs.writeFileSync(path.join(outDir, file), item.buf);
    files.push(file);
    lines.push(`${file} — ${item.r.title || "untitled"}`);
    lines.push(`  author: ${item.r.creator || "unknown"} | license: ${item.r.license || "unknown"} | provider: ${item.r.provider || "unknown"}`);
    lines.push(`  source: ${item.r.foreign_landing_url || item.r.url || ""}`);
  }
  fs.writeFileSync(path.join(outDir, "sources.txt"), lines.join("\n") + "\n");

  console.log(`ok ${files.length} reference image${files.length === 1 ? "" : "s"} → ${outDir}`);
  console.log(`  ${files.join(" ")} + sources.txt`);
  console.log(`next: open every image, then write the REFERENCE block in the recipe`);
  return 0;
}

process.exit(await main());
