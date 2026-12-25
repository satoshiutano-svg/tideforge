// Key-free web reference image fetcher: top image results from across the web.
// Uses global fetch in Node and system curl in the tiny binary (whose host has no HTTP stack).

import * as fs from "node:fs";
import { spawn } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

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
}

export interface RefFetchResult {
  outDir: string;
  files: string[];
}

export type RefsErrorKind = "search" | "empty" | "download";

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

interface PreviewChoice {
  bytes: Uint8Array;
  ext: string;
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

/** Keep top results, skipping banners/panoramas and duplicates. */
export function pickRefResults(items: readonly RefItem[], n: number): RefItem[] {
  const picked: RefItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || (!item.image && !item.origUrl)) continue;
    const { w, h } = resultSize(item);
    if (w && h && (w / h < 0.35 || w / h > 2.8)) continue;
    const key = item.origUrl || item.docid || item.id || item.image;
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

async function downloadImage(url: string, workDir: string): Promise<PreviewChoice> {
  const res = await httpRequest(url, { Referer: "https://yandex.com/" }, 8000, workDir);
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  if (!res.contentType.startsWith("image/") || res.contentType === "image/svg+xml") {
    throw new Error(`not a bitmap image (${res.contentType || "unknown type"})`);
  }
  if (res.bytes.length < 1024) throw new Error(`file too small (${res.bytes.length} B)`);
  return { bytes: res.bytes, ext: EXT_BY_TYPE[res.contentType] || "jpg" };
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

export async function fetchReferenceImages(opts: RefFetchOptions): Promise<RefFetchResult> {
  const query = opts.query.trim();
  if (!query) throw new RefsError("empty", "missing subject");
  const n = opts.n ?? 6;
  if (!Number.isInteger(n) || n < 1 || n > 12) throw new Error(`--n must be an integer 1..12, got ${n}`);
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
    const picked = pickRefResults(results, n);
    if (picked.length === 0) throw new RefsError("empty", `no image results for "${query}"`);

    const downloads = await Promise.all(
      picked.map(async (item) => {
        for (const url of refCandidateUrls(item)) {
          try {
            const img = await downloadImage(url, workDir);
            return { item, url, ...img };
          } catch {
            // Try the next candidate URL (preview → original → tiny search thumb).
          }
        }
        return null;
      }),
    );
    const ok = downloads.filter((d): d is { item: RefItem; url: string; bytes: Uint8Array; ext: string } => d !== null);
    if (ok.length === 0) throw new RefsError("download", `found ${picked.length} results but every download failed`);

    for (const old of fs.readdirSync(outDir)) {
      if (/^ref\d+\.(jpe?g|png|webp|gif|avif)$/i.test(old)) safeRm(path.join(outDir, old));
    }

    const lines: string[] = [];
    const files: string[] = [];
    for (const [i, item] of ok.entries()) {
      const file = `ref${i + 1}.${item.ext}`;
      const title = String(item.item.snippet?.title || item.item.alt || "untitled").replace(/\s+/g, " ").trim() || "untitled";
      const page = String(item.item.snippet?.url || item.item.origUrl || item.url).replace(/\s+/g, " ").trim();
      fs.writeFileSync(path.join(outDir, file), item.bytes);
      files.push(file);
      lines.push(`${file} — ${title}`);
      lines.push(`  site: ${sourceHost(item.item, item.url)}`);
      lines.push(`  page: ${page}`);
    }
    fs.writeFileSync(path.join(outDir, "sources.txt"), lines.join("\n") + "\n");
    return { outDir, files };
  } finally {
    safeRmDir(workDir);
  }
}
