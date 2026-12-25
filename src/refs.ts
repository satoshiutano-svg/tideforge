// Key-free web reference image fetcher: top image results from across the web.
// Uses global fetch in Node and system curl in the tiny binary (whose host has no HTTP stack).
// Default pulls 4 decodable JPEG/PNG photos and combines them into one labeled 2048x2048
// contact sheet (`refs.png`), keeping individual files + sources.txt. `--again` skips
// results already shown in the folder so a weak batch can be replaced with fresh photos.

import * as fs from "node:fs";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { composeRefSheet, REF_SHEET_SIZE } from "./contact-sheet.ts";
import { decodeImage, type DecodedInputImage } from "./image.ts";
import { encodePng } from "./render.ts";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

export const DEFAULT_REF_N = 4;
const MAX_RANKED_RESULTS = 64;
const SEEN_FILE = ".seen.json";
const MAX_SEEN = 2000;

export interface RefPreview {
  url?: string;
  w?: number;
  h?: number;
  fileSizeInBytes?: number;
}

export interface RefItem {
  id?: string;
  docid?: string;
  alt?: string;
  origUrl?: string;
  image?: string;
  origWidth?: number;
  origHeight?: number;
  width?: number;
  height?: number;
  snippet?: { title?: string; url?: string; domain?: string };
  viewerData?: { preview?: RefPreview[]; dups?: RefPreview[] };
}

export interface RefFetchOptions {
  query: string;
  name?: string;
  n?: number;
  out?: string;
  /** Skip results already shown in this output folder and pull the next ranked batch. */
  again?: boolean;
}

export interface RefFetchResult {
  outDir: string;
  /** Individual downloaded photos: ref1.jpg, ref2.png, ... */
  files: string[];
  /** Path to the single numbered 2K contact sheet (refs.png). */
  sheet: string;
  /** Number of photos placed on the sheet (<= requested n). */
  count: number;
  requested: number;
}

export type RefsErrorKind = "search" | "empty" | "download" | "exhausted";

export class RefsError extends Error {
  readonly kind: RefsErrorKind;
  constructor(kind: RefsErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

interface HttpResponse {
  status: number;
  contentType: string;
  bytes: Uint8Array;
}

interface SeenState {
  items: string[];
  urls: string[];
  hashes: string[];
}

interface AcceptedPhoto {
  item: RefItem;
  url: string;
  bytes: Uint8Array;
  decoded: DecodedInputImage;
  ext: string;
  hash: string;
}

interface ItemAttempt {
  ok: boolean;
  item: RefItem;
  tried: string[];
  candidate?: AcceptedPhoto;
  error?: string;
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "refs"
  );
}

export function defaultRefsRoot(): string {
  return process.platform === "win32" ? path.join(os.tmpdir(), "tideforge-refs") : "/tmp/tideforge-refs";
}

export function refsOutputDir(opts: { query: string; name?: string; out?: string }): string {
  const name = (opts.name ?? "").trim() || slugify(opts.query);
  return opts.out || path.join(defaultRefsRoot(), slugify(name));
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function collectItems(node: unknown, out: RefItem[], depth = 0): void {
  if (!node || typeof node !== "object" || depth > 8) return;
  if (Array.isArray(node)) {
    for (const v of node) collectItems(v, out, depth + 1);
    return;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec.origUrl === "string" || (rec.image && rec.snippet)) out.push(rec as RefItem);
  for (const v of Object.values(rec)) collectItems(v, out, depth + 1);
}

/** Extract image result items from a web image search results page. */
export function parseSearchPage(html: string): RefItem[] {
  const items: RefItem[] = [];
  for (const m of html.matchAll(/data-state="([^"]*)"/g)) {
    if (!m[1].includes("origUrl")) continue;
    try {
      collectItems(JSON.parse(decodeEntities(m[1])), items);
    } catch {
      // Ignore state blobs that are not plain JSON.
    }
  }
  return items;
}

function resultSize(item: RefItem): { w: number; h: number } {
  const w = Number(item.origWidth || item.width) || 0;
  const h = Number(item.origHeight || item.height) || 0;
  return { w, h };
}

function refItemKey(item: RefItem): string {
  return String(item.origUrl || item.docid || item.id || item.image || "").trim();
}

/** Keep top results, skipping banners/panoramas and duplicates. */
export function pickRefResults(items: readonly RefItem[], n: number): RefItem[] {
  const picked: RefItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || (!item.image && !item.origUrl)) continue;
    const { w, h } = resultSize(item);
    if (w && h && (w / h < 0.35 || w / h > 2.8)) continue;
    const key = refItemKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    picked.push(item);
    if (picked.length >= n) break;
  }
  return picked;
}

/** Download order for one result: mid-size preview, original, small search thumb. */
export function refCandidateUrls(item: RefItem): string[] {
  const pool = [...(item.viewerData?.preview ?? []), ...(item.viewerData?.dups ?? [])].filter(
    (p): p is Required<Pick<RefPreview, "url" | "w" | "h">> & RefPreview =>
      Boolean(p && p.url && p.w && p.h),
  );
  const mid = pool
    .filter((p) => {
      const max = Math.max(p.w, p.h);
      return max >= 480 && max <= 1200;
    })
    .sort((a, b) => (a.fileSizeInBytes || 0) - (b.fileSizeInBytes || 0));
  const urls: string[] = [];
  if (mid[0]?.url) urls.push(mid[0].url);
  if (item.origUrl) urls.push(item.origUrl);
  if (item.image) urls.push(item.image.startsWith("//") ? "https:" + item.image : item.image);
  return [...new Set(urls.filter(Boolean))];
}

function findCurl(): string | null {
  const win = process.platform === "win32";
  const pathEnv = process.env.PATH || process.env.Path || "";
  const sep = win ? ";" : ":";
  const names = win ? ["curl.exe", "curl"] : ["curl"];
  for (const rawDir of pathEnv.split(sep)) {
    const dir = rawDir.replace(/^"+|"+$/g, "");
    if (!dir) continue;
    for (const nm of names) {
      const candidate = path.join(dir, nm);
      try {
        if (fs.existsSync(candidate)) return win ? candidate.replace(/\//g, "\\") : candidate;
      } catch {
        // keep scanning
      }
    }
  }
  return null;
}

function safeRm(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // best-effort cleanup
  }
}

function safeRmDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}

let tmpSeq = 0;

function curlRequest(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  workDir: string,
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const curl = findCurl();
    if (!curl) {
      reject(new Error("system curl not found (install curl or use browser/web-search image tools)"));
      return;
    }
    const id = ++tmpSeq;
    const bodyPath = path.join(workDir, `body-${id}.tmp`);
    const headPath = path.join(workDir, `head-${id}.tmp`);
    const args = [
      "-fsSL",
      "--max-time",
      String(Math.ceil(timeoutMs / 1000)),
      "-A",
      UA,
      "-D",
      headPath,
      "-o",
      bodyPath,
    ];
    for (const key of Object.keys(headers)) args.push("-H", `${key}: ${headers[key]}`);
    args.push(url);

    let settled = false;
    let child;
    try {
      child = spawn(curl, args, { stdio: ["ignore", "ignore", "ignore"] });
    } catch (err) {
      reject(new Error(`could not run system curl: ${(err as Error).message}`));
      return;
    }
    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      safeRm(headPath);
      safeRm(bodyPath);
      reject(err);
    };
    child.once("error", () => fail(new Error("could not run system curl (needed for web search)")));
    child.once("close", (code: number) => {
      if (settled) return;
      if (code !== 0) {
        const msg = code === 22 ? "HTTP error from server" : code === 28 ? "request timed out" : `curl failed (exit ${code})`;
        fail(new Error(msg));
        return;
      }
      let status = 200;
      let contentType = "";
      let bytes = new Uint8Array(0);
      try {
        const rawHeaders = String(fs.readFileSync(headPath, "utf8"));
        let statusMatch: RegExpExecArray | null;
        const statusRe = /^HTTP\/\S+\s+(\d{3})/gim;
        while ((statusMatch = statusRe.exec(rawHeaders))) status = Number(statusMatch[1]);
        let ctMatch: RegExpExecArray | null;
        let lastCt = "";
        const ctRe = /^content-type:\s*([^\r\n;]+)/gim;
        while ((ctMatch = ctRe.exec(rawHeaders))) lastCt = ctMatch[1].trim().toLowerCase();
        contentType = lastCt;
        bytes = new Uint8Array(fs.readFileSync(bodyPath));
      } catch (err) {
        fail(new Error(`could not read curl output: ${(err as Error).message}`));
        return;
      }
      settled = true;
      safeRm(headPath);
      safeRm(bodyPath);
      resolve({ status, contentType, bytes });
    });
  });
}

async function httpRequest(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  workDir: string,
): Promise<HttpResponse> {
  const fetchFn = (globalThis as { fetch?: typeof fetch }).fetch;
  if (typeof fetchFn === "function") {
    const res = await fetchFn(url, {
      headers: { "user-agent": UA, ...headers },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "follow",
    });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    return { status: res.status, contentType, bytes };
  }
  return curlRequest(url, headers, timeoutMs, workDir);
}

async function searchWeb(query: string, workDir: string): Promise<RefItem[]> {
  const url = "https://yandex.com/images/search?text=" + encodeURIComponent(query) + "&lr=87";
  const res = await httpRequest(url, { "Accept-Language": "en-US,en;q=0.9" }, 20000, workDir);
  if (res.status < 200 || res.status >= 300) throw new Error(`image search HTTP ${res.status}`);
  const html = new TextDecoder().decode(res.bytes);
  const items = parseSearchPage(html);
  if (items.length) return items;
  if (/captcha|not a robot/i.test(html)) throw new Error("image search asked for a captcha");
  throw new Error("no image results on the page");
}

async function downloadImage(url: string, workDir: string): Promise<Uint8Array> {
  const res = await httpRequest(url, { Referer: "https://yandex.com/" }, 8000, workDir);
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  if (res.bytes.length < 1024) throw new Error(`file too small (${res.bytes.length} B)`);
  return res.bytes;
}

function makeWorkDir(outDir: string): string {
  const dir = path.join(outDir, `.refs-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sourceHost(item: RefItem, downloadedUrl: string): string {
  if (item.snippet?.domain) return item.snippet.domain;
  for (const u of [item.snippet?.url, item.origUrl, downloadedUrl]) {
    if (!u) continue;
    const host = String(u)
      .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
      .split(/[/?#]/)[0]
      .replace(/^www\./i, "");
    if (host) return host;
  }
  return "unknown";
}

function readSeen(outDir: string): SeenState {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(outDir, SEEN_FILE), "utf8")) as Partial<SeenState>;
    const list = (v: unknown): string[] =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    return { items: list(raw.items), urls: list(raw.urls), hashes: list(raw.hashes) };
  } catch {
    return { items: [], urls: [], hashes: [] };
  }
}

function writeSeen(outDir: string, seen: SeenState): void {
  const cap = (a: string[]): string[] => [...new Set(a)].slice(-MAX_SEEN);
  fs.writeFileSync(
    path.join(outDir, SEEN_FILE),
    JSON.stringify({ items: cap(seen.items), urls: cap(seen.urls), hashes: cap(seen.hashes) }) + "\n",
  );
}

async function downloadAndDecodeItem(
  item: RefItem,
  workDir: string,
  skipUrls?: ReadonlySet<string>,
): Promise<ItemAttempt> {
  const tried: string[] = [];
  let lastError = "no candidate URLs";
  for (const url of refCandidateUrls(item)) {
    if (skipUrls && skipUrls.has(url)) {
      lastError = "candidate URL was already tried in an earlier batch";
      continue;
    }
    tried.push(url);
    try {
      const bytes = await downloadImage(url, workDir);
      const decoded = decodeImage(bytes);
      const hash = createHash("sha256").update(decoded.rgba).digest("hex");
      return {
        ok: true,
        item,
        tried,
        candidate: { item, url, bytes, decoded, ext: decoded.ext, hash },
      };
    } catch (err) {
      // Unsupported (WebP/AVIF/GIF) or broken candidates fall through to the next URL.
      lastError = (err as Error).message;
    }
  }
  return { ok: false, item, tried, error: lastError };
}

export async function fetchReferenceImages(opts: RefFetchOptions): Promise<RefFetchResult> {
  const query = opts.query.trim();
  if (!query) throw new RefsError("empty", "missing subject");
  const n = opts.n ?? DEFAULT_REF_N;
  if (!Number.isInteger(n) || n < 1 || n > 12) throw new Error(`--n must be an integer 1..12, got ${n}`);
  const again = opts.again === true;
  const outDir = refsOutputDir({ query, name: opts.name, out: opts.out });
  fs.mkdirSync(outDir, { recursive: true });
  const workDir = makeWorkDir(outDir);
  try {
    let results: RefItem[];
    try {
      results = await searchWeb(query, workDir);
    } catch (err) {
      throw new RefsError("search", `could not search the web for "${query}": ${(err as Error).message}`);
    }
    const ranked = pickRefResults(results, MAX_RANKED_RESULTS);
    if (ranked.length === 0) throw new RefsError("empty", `no image results for "${query}"`);

    const seen = readSeen(outDir);
    const seenItems = new Set(seen.items);
    const seenUrls = new Set(seen.urls);
    const seenHashes = new Set(seen.hashes);
    const pool = again ? ranked.filter((it) => !seenItems.has(refItemKey(it))) : ranked;
    if (pool.length === 0) {
      throw new RefsError(
        "exhausted",
        `no fresh image results left for "${query}" (${ranked.length} ranked results already shown)`,
      );
    }

    const accepted: AcceptedPhoto[] = [];
    const acceptedHashes = new Set<string>();
    const commitKeys: string[] = [];
    const commitUrls: string[] = [];
    const commitHashes: string[] = [];
    let cursor = 0;
    while (cursor < pool.length && accepted.length < n) {
      const need = n - accepted.length;
      const batch = pool.slice(cursor, cursor + need);
      cursor += batch.length;
      const attempts = await Promise.all(
        batch.map((item) => downloadAndDecodeItem(item, workDir, again ? seenUrls : undefined)),
      );
      for (const at of attempts) {
        if (accepted.length >= n) break;
        commitKeys.push(refItemKey(at.item));
        for (const u of at.tried) commitUrls.push(u);
        if (!at.ok || !at.candidate) continue;
        const hash = at.candidate.hash;
        commitHashes.push(hash);
        if (acceptedHashes.has(hash) || (again && seenHashes.has(hash))) continue; // same pixels
        acceptedHashes.add(hash);
        accepted.push(at.candidate);
      }
    }
    if (accepted.length === 0) {
      throw new RefsError(
        "download",
        `found ${pool.length} results but no decodable JPEG/PNG images downloaded`,
      );
    }

    // Replace previous outputs only after a new batch is safely in memory.
    for (const old of fs.readdirSync(outDir)) {
      if (/^ref\d+\.(jpe?g|png|webp|gif|avif)$/i.test(old) || old === "refs.png") {
        safeRm(path.join(outDir, old));
      }
    }

    const sheet = composeRefSheet(accepted.map((a) => a.decoded), REF_SHEET_SIZE);
    const sheetPng = encodePng(sheet.width, sheet.height, sheet.rgba, 3);
    const lines: string[] = [];
    const files: string[] = [];
    for (const [i, item] of accepted.entries()) {
      const file = `ref${i + 1}.${item.ext}`;
      const title = String(item.item.snippet?.title || item.item.alt || "untitled").replace(/\s+/g, " ").trim() || "untitled";
      const page = String(item.item.snippet?.url || item.item.origUrl || item.url).replace(/\s+/g, " ").trim();
      fs.writeFileSync(path.join(outDir, file), item.bytes);
      files.push(file);
      lines.push(`${file} — ${title}`);
      lines.push(`  site: ${sourceHost(item.item, item.url)}`);
      lines.push(`  page: ${page}`);
    }
    const sheetPath = path.join(outDir, "refs.png");
    fs.writeFileSync(sheetPath, sheetPng);
    fs.writeFileSync(path.join(outDir, "sources.txt"), lines.join("\n") + "\n");
    writeSeen(outDir, {
      items: [...seen.items, ...commitKeys],
      urls: [...seen.urls, ...commitUrls],
      hashes: [...seen.hashes, ...commitHashes],
    });
    return { outDir, files, sheet: sheetPath, count: accepted.length, requested: n };
  } finally {
    safeRmDir(workDir);
  }
}
