// Build pipeline: recipe loader -> compiled asset -> formats + checks + previews + report.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as nodeModule from "node:module";
import {
  type AssetStats,
  type AssetDef,
  type CompiledAsset,
  type CompiledNode,
  type ResolvedBudget,
  compileAsset,
  isAssetDef,
  quatToEulerXYZ,
  rigSummary,
  type RigSummary,
} from "./core.ts";
import type { Rgb } from "./core.ts";
import * as coreRuntime from "./core.ts";
import * as geometryRuntime from "./geometry.ts";
import * as mapsRuntime from "./maps.ts";
import * as materialsRuntime from "./materials.ts";
import * as meshOpsRuntime from "./mesh-ops.ts";
import * as deformersRuntime from "./deformers.ts";
import * as kitsRuntime from "./kits.ts";
import * as sdfRuntime from "./sdf.ts";
import * as characterRuntime from "./character.ts";
import * as gearRuntime from "./gear.ts";
import * as bakeRuntime from "./bake.ts";
import * as rigRuntime from "./rig.ts";
import {
  FORMAT_NAMES,
  GENERATOR,
  type FormatName,
  type TextureSummary,
  buildGlb,
  textureSummary,
  writeFormatFiles,
} from "./formats.ts";
import {
  type CheckResult,
  type Comparison,
  type Gremlin,
  type Report,
  buildReport,
  compareSnapshots,
  diagnoseAsset,
  loadSnapshot,
  runChecks,
  snapshotFromAsset,
} from "./diagnose.ts";
import {
  LIGHTING_PRESETS,
  encodePng,
  renderAscii,
  renderDiagnosticSheet,
  renderHero,
  renderTurnaroundSheet,
  composeViewsSheet,
  prepareScene,
  renderViewPrepared,
  renderViewsSheet,
  renderViewsTile,
  viewsTileSize,
  type LightingPreset,
  type RenderMode,
  type RenderStyle,
  type RenderedImage,
  type ViewOptions,
} from "./render.ts";

export type PreviewKind = "views" | "hero" | "sheet" | "diag";

export interface BuildOptions {
  /** Exact output directory; defaults to <cwd>/out/<asset.name>. */
  outDir?: string;
  /** Formats to write (default ["glb"]). */
  formats?: FormatName[];
  /** Previews to render; none by default. */
  preview?: PreviewKind[];
  heroSize?: number;
  sheetTile?: [number, number];
  ssaa?: number;
  heroSsaa?: number;
  /** Overall square edge for views.png (default 2048, fast 1024). */
  viewsSize?: number;
  /** Print/return a compact ASCII preview. */
  ascii?: boolean;
  /** Write report.json. */
  report?: boolean;
  /** Compare against a previous build directory or manifest.json. */
  against?: string;
  /** Lower quality for speed. */
  fast?: boolean;
  /** Disable screen-space ambient occlusion in beauty previews. */
  noSsao?: boolean;
  /** Lighting preset for beauty/clay previews (default "studio"). */
  lighting?: LightingPreset;
  /** Exposure multiplier before ACES tone mapping (default 1). */
  exposure?: number;
  /** Preview width for diagnostics/hero overrides. */
  previewWidth?: number;
  previewHeight?: number;
  /** @internal Disable spawning parallel preview worker processes. */
  serialPreviews?: boolean;
  /** @internal Pre-rendered previews (from buildRecipe's parallel stage). */
  preRenderedPreviews?: Partial<Record<PreviewKind, { timeMs: number }>>;
  /** @internal Pre-rendered four-angle views sheet (from buildRecipe's parallel stage). */
  preRenderedViews?: { timeMs: number };
  /** @internal Wall time spent in the parallel preview stage. */
  previewWallMs?: number;
}

export interface ManifestNode {
  name: string;
  kind: "group" | "part" | "anchor";
  material?: string;
  triangles?: number;
  children?: ManifestNode[];
}

export interface ManifestAnchor {
  name: string;
  path: string;
  pos: [number, number, number];
  rot: [number, number, number];
}

export interface AssetManifest {
  schema: "tideforge.manifest/1";
  format: "glTF 2.0 Binary (.glb)";
  generator: string;
  name: string;
  title: string;
  description: string;
  coordinateSystem: "Right-handed Y-up, 1 unit = 1 meter";
  units: string;
  files: {
    glb?: string;
    gltf?: string;
    obj?: string;
    stl?: string;
    ply?: string;
    views?: string;
    hero?: string;
    sheet?: string;
    diagnostics?: string;
    report?: string;
  };
  /** Recipe camera presets (see `views` in defineAsset). */
  views?: Array<{ name: string; eye: number[]; target: number[]; fov: number }>;
  bytes: number;
  sha256: string;
  bounds: { min: number[]; max: number[]; size: number[]; center: number[] };
  stats: AssetStats;
  budget: ResolvedBudget;
  checksPassed: boolean;
  checks: CheckResult[];
  materials: Array<{
    name: string;
    color: string;
    linear: Rgb;
    roughness: number;
    metallic: number;
    alpha: number;
    doubleSided: boolean;
    emissive?: string;
    emissiveStrength?: number;
    texture?: string;
    maps?: {
      albedo?: string;
      normal?: string;
      orm?: string;
      normalScale?: number;
    };
    mapSize?: number;
  }>;
  /** Embedded texture inventory (legacy textures and procedural PBR maps). */
  textures?: TextureSummary;
  /** Skeleton/skin summary (only when the recipe defines a rig). */
  rig?: RigSummary;
  /** Named empty anchor/socket nodes (only when the scene contains anchors). */
  anchors?: ManifestAnchor[];
  hierarchy: ManifestNode;
}

// ---------------------------------------------------------------------------
// Recipe loader (no module resolution: works in Node source and in a single binary)
// ---------------------------------------------------------------------------

const RECIPE_RUNTIME: Record<string, unknown> = {
  ...coreRuntime, ...geometryRuntime, ...mapsRuntime, ...materialsRuntime,
  ...meshOpsRuntime, ...deformersRuntime, ...kitsRuntime,
  ...sdfRuntime, ...characterRuntime, ...gearRuntime, ...bakeRuntime, ...rigRuntime,
};

function stripTypeScript(source: string): string {
  const g = globalThis as any;
  // Bun's compiled binary has Bun.Transpiler; Node has module.stripTypeScriptTypes.
  if (g.Bun?.Transpiler) {
    return new g.Bun.Transpiler({ loader: "ts" }).transformSync(source) as string;
  }
  const strip = (nodeModule as any).stripTypeScriptTypes;
  if (typeof strip === "function") {
    // Keep stdout/stderr token-clean: hide Node's one-time ExperimentalWarning.
    const orig = process.emitWarning;
    process.emitWarning = ((warning: any, ...rest: any[]) => {
      if (String(warning).includes("stripTypeScriptTypes")) return;
      return (orig as any).call(process, warning, ...rest);
    }) as typeof process.emitWarning;
    try {
      return strip(source, { mode: "strip" }) as string;
    } finally {
      process.emitWarning = orig;
    }
  }
  throw new Error("This runtime cannot strip TypeScript types (need Node >=22.18 or Bun)");
}

function bindImport(spec: string): string {
  const items: string[] = [];
  for (const raw of spec.split(",")) {
    let s = raw.trim();
    if (!s) continue;
    s = s.replace(/^type\s+/, "");
    const asMatch = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(s);
    if (asMatch) items.push(`${asMatch[1]}: ${asMatch[2]}`);
    else if (/^[\w$]+$/.test(s)) items.push(s);
  }
  return items.length > 0 ? `const { ${items.join(", ")} } = __tf;` : "";
}

/** Evaluate a single-file TS recipe source with the tideforge API injected as `tideforge`. */
export function evaluateRecipeSource(source: string, filename = "recipe.ts"): AssetDef {
  let js = stripTypeScript(source);
  // `import type` bindings are removed by the type stripper in Node; guard for other runtimes.
  js = js.replace(/import\s+type\s*\{[^}]*\}\s*from\s*["']tideforge["']\s*;?/g, "");
  // Namespace import: import * as tf from "tideforge"; -> const tf = __tf;
  js = js.replace(/import\s*\*\s*as\s+([\w$]+)\s+from\s*["']tideforge["']\s*;?/g, "const $1 = __tf;");
  // Named import: import { a, b as c } from "tideforge"; -> destructure from __tf.
  js = js.replace(/import\s*\{([\s\S]*?)\}\s*from\s*["']tideforge["']\s*;?/g, (_m, spec: string) => bindImport(spec));
  if (/\bimport\s*[\w*{("']/.test(js)) {
    throw new Error(`${filename}: recipes must be self-contained and only import from "tideforge"`);
  }
  const exportMatch = /export\s+default\s+/.exec(js);
  if (!exportMatch) throw new Error(`${filename}: recipe must use "export default defineAsset({ ... })"`);
  js = js.replace(/export\s+default\s+/, "return ");
  // Remove any remaining `export` keywords (e.g. helper exports) defensively.
  js = js.replace(/^\s*export\s+/gm, "");
  let candidate: unknown;
  try {
    const fn = new Function("__tf", js) as (tf: Record<string, unknown>) => unknown;
    candidate = fn(RECIPE_RUNTIME);
  } catch (err) {
    throw new Error(`${filename}: ${(err as Error).message}`);
  }
  if (!isAssetDef(candidate)) {
    throw new Error(`Recipe ${filename} must default-export defineAsset({ ... })`);
  }
  return candidate;
}

export async function loadRecipe(recipePath: string): Promise<{ spec: AssetDef; resolvedPath: string }> {
  const resolved = path.resolve(recipePath);
  if (!fs.existsSync(resolved)) throw new Error(`Recipe not found: ${recipePath}`);
  const source = fs.readFileSync(resolved, "utf8");
  const spec = evaluateRecipeSource(source, recipePath);
  return { spec, resolvedPath: resolved };
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

function manifestNode(asset: CompiledAsset, node: CompiledNode): ManifestNode {
  if (node.kind === "part" && node.partIndex !== undefined) {
    const p = asset.parts[node.partIndex];
    return {
      name: node.name,
      kind: "part",
      material: asset.materials[p.material].name,
      triangles: p.geometry.indices.length / 3,
    };
  }
  if (node.kind === "anchor") return { name: node.name, kind: "anchor" };
  const out: ManifestNode = { name: node.name, kind: "group" };
  if (node.children.length > 0) out.children = node.children.map((c) => manifestNode(asset, c));
  return out;
}

export interface BuildFiles {
  glb?: string;
  gltf?: string;
  obj?: string;
  stl?: string;
  ply?: string;
  views?: string;
  hero?: string;
  sheet?: string;
  diagnostics?: string;
  report?: string;
  manifest: string;
  /** Every written path keyed by format name, including secondary files. */
  formatFiles: Record<string, string[]>;
}

export interface BuildResult {
  manifest: AssetManifest;
  outDir: string;
  files: BuildFiles;
  checksOk: boolean;
  ok: boolean;
  gremlins: Gremlin[];
  summary: { errors: number; warnings: number; infos: number };
  comparison?: Comparison;
  ascii?: string;
  report?: Report;
  timingsMs: Record<string, number>;
}

function normalizeFormats(formats: FormatName[] | undefined): FormatName[] {
  if (!formats || formats.length === 0) return ["glb"];
  const out: FormatName[] = [];
  for (const f of formats) {
    if (!FORMAT_NAMES.includes(f)) throw new Error(`Unknown format "${f}" (supported: ${FORMAT_NAMES.join(", ")})`);
    if (!out.includes(f)) out.push(f);
  }
  return out;
}

export const PREVIEW_FILES: Record<PreviewKind, string> = {
  views: "views.png",
  hero: "hero.png",
  sheet: "sheet.png",
  diag: "diagnostics.png",
};

/** Overall square edge for views.png (even 2x2 grid, 512..4096 px). */
export function viewsTotalSize(opts: BuildOptions): number {
  const n = Math.floor(Number(opts.viewsSize ?? (opts.fast ? 1024 : 2048)));
  return Math.max(512, Math.min(4096, Number.isFinite(n) ? n : 2048));
}

/** Render one preview and write its PNG. Returns elapsed ms. */
export function renderPreviewToFile(
  asset: CompiledAsset,
  outDir: string,
  kind: PreviewKind,
  glbBytes: number,
  opts: BuildOptions,
): number {
  const s = performance.now();
  const fast = opts.fast === true;
  const ssaa = Math.max(1, Math.min(4, Math.round(opts.ssaa ?? (fast ? 1 : 2))));
  const ssao = !opts.noSsao;
  const pngLevel = fast ? 1 : 4;
  const style: RenderStyle = {
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
  };
  if (kind === "views") {
    const views = renderViewsSheet(asset, { totalSize: viewsTotalSize(opts), ssaa, ssao, ...style });
    fs.writeFileSync(path.join(outDir, PREVIEW_FILES.views), encodePng(views.width, views.height, views.rgba, pngLevel));
  } else if (kind === "hero") {
    const hero = renderHero(asset, { size: opts.heroSize ?? (fast ? 512 : 1024), ssaa: opts.heroSsaa ?? ssaa, ssao, ...style });
    fs.writeFileSync(path.join(outDir, PREVIEW_FILES.hero), encodePng(hero.width, hero.height, hero.rgba, pngLevel));
  } else if (kind === "sheet") {
    const [tw, th] = opts.sheetTile ?? (fast ? [420, 300] : [560, 400]);
    const sheet = renderTurnaroundSheet(asset, {
      tileWidth: tw,
      tileHeight: th,
      ssaa,
      glbBytes,
      ssao,
      ...style,
    });
    fs.writeFileSync(path.join(outDir, PREVIEW_FILES.sheet), encodePng(sheet.width, sheet.height, sheet.rgba, pngLevel));
  } else {
    const diag = renderDiagnosticSheet(asset, {
      tileWidth: opts.sheetTile?.[0] ?? (fast ? 420 : 560),
      tileHeight: opts.sheetTile?.[1] ?? (fast ? 300 : 400),
      // Flat diagnostic modes (normals/albedo/UV) don't need supersampling; wireframe still reads well at 1x.
      ssaa: Math.max(1, ssaa - 1),
      glbBytes,
    });
    fs.writeFileSync(path.join(outDir, PREVIEW_FILES.diag), encodePng(diag.width, diag.height, diag.rgba, pngLevel));
  }
  return Math.round(performance.now() - s);
}

/** @internal Entry point for the hidden `__preview` worker command. */
export async function renderSinglePreview(
  recipePath: string,
  kind: PreviewKind,
  opts: BuildOptions,
): Promise<{ file: string; timeMs: number }> {
  const { spec } = await loadRecipe(recipePath);
  const asset = compileAsset(spec);
  const glbBytes = kind === "hero" || kind === "views" ? 0 : buildGlb(asset).glb.byteLength;
  const outDir = path.resolve(opts.outDir ?? path.join(process.cwd(), "out", asset.name));
  fs.mkdirSync(outDir, { recursive: true });
  const timeMs = renderPreviewToFile(asset, outDir, kind, glbBytes, opts);
  return { file: path.join(outDir, PREVIEW_FILES[kind]), timeMs };
}

interface PreviewChildResult {
  kind: PreviewKind;
  ok: boolean;
  ms: number;
}

/** Spawn this same executable (binary or Node + cli.ts) with worker args. */
function spawnWorker(args: string[]): Promise<{ ok: boolean; ms: number }> {
  const argv1 = process.argv[1];
  const scriptMode =
    typeof argv1 === "string" &&
    argv1 !== process.execPath &&
    /\.[cm]?[jt]sx?$/.test(argv1) &&
    fs.existsSync(argv1);
  const cmd = process.execPath;
  const fullArgs = scriptMode ? [argv1, ...args] : args;
  return new Promise((resolve) => {
    const started = performance.now();
    let settled = false;
    const done = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      resolve({ ok, ms: Math.max(1, Math.round(performance.now() - started)) });
    };
    let child;
    try {
      child = spawn(cmd, fullArgs, {
        stdio: ["ignore", "ignore", "ignore"],
        env: { ...process.env, TIDEFORGE_PREVIEW_CHILD: "1" },
      });
    } catch {
      done(false);
      return;
    }
    child.once("error", () => done(false));
    child.once("close", (code) => done(code === 0));
  });
}

/** Spawn one whole-image preview worker. */
async function spawnPreviewChild(recipePath: string, kind: PreviewKind, outDir: string, opts: BuildOptions): Promise<PreviewChildResult> {
  const args = ["__preview", recipePath, kind, "--out", outDir];
  if (opts.fast) args.push("--fast");
  if (opts.ssaa !== undefined) args.push("--ssaa", String(opts.ssaa));
  if (opts.heroSsaa !== undefined) args.push("--hero-ssaa", String(opts.heroSsaa));
  if (opts.heroSize !== undefined) args.push("--hero-size", String(opts.heroSize));
  if (opts.noSsao) args.push("--no-ssao");
  if (opts.lighting !== undefined) args.push("--lighting", opts.lighting);
  if (opts.exposure !== undefined) args.push("--exposure", String(opts.exposure));
  if (opts.sheetTile) args.push("--sheet-tile", `${opts.sheetTile[0]}x${opts.sheetTile[1]}`);
  const res = await spawnWorker(args);
  return { kind, ok: res.ok, ms: res.ms };
}

/** @internal Render one tile of views.png in a worker; writes raw RGBA to `<out>/views_tile_<index>.rgba`. */
export async function renderViewsTileWorker(
  recipePath: string,
  index: number,
  tileSize: number,
  opts: BuildOptions,
): Promise<{ file: string; timeMs: number }> {
  const { spec } = await loadRecipe(recipePath);
  const asset = compileAsset(spec);
  const fast = opts.fast === true;
  const ssaa = Math.max(1, Math.min(4, Math.round(opts.ssaa ?? (fast ? 1 : 2))));
  const outDir = path.resolve(opts.outDir ?? path.join(process.cwd(), "out", asset.name));
  fs.mkdirSync(outDir, { recursive: true });
  const started = performance.now();
  const style: RenderStyle = {
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
  };
  const tile = renderViewsTile(prepareScene(asset), index, tileSize, ssaa, 30, !opts.noSsao, style);
  const file = path.join(outDir, `views_tile_${index}.rgba`);
  fs.writeFileSync(file, tile.rgba);
  return { file, timeMs: Math.round(performance.now() - started) };
}

/** Render the four views.png tiles in parallel workers and compose the PNG in the parent. */
async function renderViewsParallel(
  recipePath: string,
  outDir: string,
  opts: BuildOptions,
): Promise<{ ok: boolean; timeMs: number }> {
  const started = performance.now();
  const total = viewsTotalSize(opts);
  const tileSize = viewsTileSize(total);
  const fast = opts.fast === true;
  const ssaa = Math.max(1, Math.min(4, Math.round(opts.ssaa ?? (fast ? 1 : 2))));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tideforge-views-"));
  try {
    const jobs = [0, 1, 2, 3].map((i) => {
      const args = ["__views_tile", recipePath, String(i), "--tile-size", String(tileSize), "--out", tmpDir, "--ssaa", String(ssaa)];
      if (opts.noSsao) args.push("--no-ssao");
      if (opts.lighting !== undefined) args.push("--lighting", opts.lighting);
      if (opts.exposure !== undefined) args.push("--exposure", String(opts.exposure));
      return spawnWorker(args);
    });
    const results = await Promise.all(jobs);
    if (!results.every((r) => r.ok)) return { ok: false, timeMs: Math.round(performance.now() - started) };
    const tiles: RenderedImage[] = [];
    for (let i = 0; i < 4; i++) {
      const raw = fs.readFileSync(path.join(tmpDir, `views_tile_${i}.rgba`));
      if (raw.byteLength !== tileSize * tileSize * 4) return { ok: false, timeMs: Math.round(performance.now() - started) };
      tiles.push({ width: tileSize, height: tileSize, rgba: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) });
    }
    const sheet = composeViewsSheet(tiles);
    const png = encodePng(sheet.width, sheet.height, sheet.rgba, fast ? 1 : 4);
    fs.writeFileSync(path.join(outDir, PREVIEW_FILES.views), png);
    return { ok: true, timeMs: Math.round(performance.now() - started) };
  } catch {
    return { ok: false, timeMs: Math.round(performance.now() - started) };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function buildRecipe(recipePath: string, opts: BuildOptions = {}): Promise<BuildResult> {
  const { spec, resolvedPath } = await loadRecipe(recipePath);
  const previews = opts.preview ?? [];
  let preRenderedPreviews: Partial<Record<PreviewKind, { timeMs: number }>> | undefined;
  let preRenderedViews: { timeMs: number } | undefined;
  let previewWallMs: number | undefined;

  // Previews render in parallel worker processes: whole images for hero/sheet/
  // diagnostics, and four tile workers for the default four-angle views.png.
  const isWorker = process.env.TIDEFORGE_PREVIEW_CHILD === "1" || process.env.TIDEFORGE_SERIAL_PREVIEWS === "1";
  const wantsViews = previews.includes("views");
  const wholePreviews = previews.filter((k) => k !== "views");
  if ((previews.length > 1 || wantsViews) && !opts.serialPreviews && !isWorker && os.availableParallelism() > 1) {
    const outDir = path.resolve(opts.outDir ?? path.join(process.cwd(), "out", spec.name));
    fs.mkdirSync(outDir, { recursive: true });
    const started = performance.now();
    const wholeJobs = wholePreviews.map((kind) => spawnPreviewChild(recipePath, kind, outDir, opts));
    const viewsJob = wantsViews ? renderViewsParallel(recipePath, outDir, opts) : Promise.resolve(null);
    const [results, viewsRes] = await Promise.all([Promise.all(wholeJobs), viewsJob]);
    const elapsed = Math.round(performance.now() - started);
    const map: Partial<Record<PreviewKind, { timeMs: number }>> = {};
    for (const r of results) if (r.ok) map[r.kind] = { timeMs: r.ms };
    if (Object.keys(map).length > 0) preRenderedPreviews = map;
    if (viewsRes?.ok) preRenderedViews = { timeMs: viewsRes.timeMs };
    if (preRenderedPreviews || preRenderedViews) previewWallMs = elapsed;
  }

  const merged: BuildOptions = {
    ...opts,
    ...(preRenderedPreviews ? { preRenderedPreviews } : {}),
    ...(preRenderedViews ? { preRenderedViews } : {}),
    ...(previewWallMs !== undefined ? { previewWallMs } : {}),
  };
  return buildAssetSpec(spec, merged, resolvedPath);
}

export function buildAssetSpec(spec: AssetDef, opts: BuildOptions = {}, _recipePath = ""): BuildResult {
  const t0 = performance.now();
  const asset = compileAsset(spec);
  const t1 = performance.now();
  const formats = normalizeFormats(opts.formats);
  const glbResult = buildGlb(asset);
  const checks = runChecks(asset, glbResult.glb);
  const checksOk = checks.every((c) => c.ok);
  const t2 = performance.now();

  const diagnosis = diagnoseAsset(asset, glbResult.glb);
  const t3 = performance.now();

  const outDir = path.resolve(opts.outDir ?? path.join(process.cwd(), "out", asset.name));
  fs.mkdirSync(outDir, { recursive: true });
  const baseName = asset.name;
  const files: BuildFiles = { manifest: "", formatFiles: {} };
  const manifestFiles: AssetManifest["files"] = {};
  const formatInfo: Record<string, { primary: string; bytes: number }> = {};

  for (const fmt of formats) {
    const written = writeFormatFiles(asset, baseName, outDir, fmt);
    files.formatFiles[fmt] = written.files.map((f) => path.join(outDir, f));
    formatInfo[fmt] = { primary: written.primary, bytes: written.bytes };
    const primaryPath = path.join(outDir, written.primary);
    if (fmt === "glb") { files.glb = primaryPath; manifestFiles.glb = written.primary; }
    else if (fmt === "gltf") { files.gltf = primaryPath; manifestFiles.gltf = written.primary; }
    else if (fmt === "obj") { files.obj = primaryPath; manifestFiles.obj = written.primary; }
    else if (fmt === "stl") { files.stl = primaryPath; manifestFiles.stl = written.primary; }
    else if (fmt === "ply") { files.ply = primaryPath; manifestFiles.ply = written.primary; }
  }
  const t4 = performance.now();

  // Previews (opt-in). Pre-rendered previews come from buildRecipe's parallel stage.
  const previews = opts.preview ?? [];
  const fast = opts.fast === true;
  const timingsMs: Record<string, number> = {};
  for (const kind of previews) {
    const filePath = path.join(outDir, PREVIEW_FILES[kind]);
    const pre = opts.preRenderedPreviews?.[kind];
    if (kind === "views" && opts.preRenderedViews && fs.existsSync(filePath)) {
      timingsMs[kind] = opts.preRenderedViews.timeMs;
    } else if (pre && fs.existsSync(filePath)) {
      timingsMs[kind] = pre.timeMs;
    } else {
      timingsMs[kind] = renderPreviewToFile(asset, outDir, kind, glbResult.glb.byteLength, opts);
    }
    files[kind === "diag" ? "diagnostics" : kind] = filePath;
    manifestFiles[kind === "diag" ? "diagnostics" : kind] = PREVIEW_FILES[kind];
  }
  let ascii: string | undefined;
  if (opts.ascii) {
    const s = performance.now();
    ascii = renderAscii(asset, { width: fast ? 48 : 64 });
    timingsMs.ascii = Math.round(performance.now() - s);
  }
  const t5 = performance.now();

  // Comparison against a previous build.
  let comparison: Comparison | undefined;
  if (opts.against) {
    const { snapshot } = loadSnapshot(opts.against);
    const after = snapshotFromAsset(asset, glbResult.glb.byteLength, checks);
    comparison = compareSnapshots(snapshot, after, opts.against);
  }

  const sha256 = createHash("sha256").update(glbResult.glb).digest("hex");
  timingsMs.compile = Math.round(t1 - t0);
  timingsMs.glb = Math.round(t2 - t1);
  timingsMs.diagnose = Math.round(t3 - t2);
  timingsMs.formats = Math.round(t4 - t3);
  timingsMs.preview = opts.previewWallMs !== undefined ? Math.round(opts.previewWallMs) : Math.round(t5 - t4);

  const manifest: AssetManifest = {
    schema: "tideforge.manifest/1",
    format: "glTF 2.0 Binary (.glb)",
    generator: GENERATOR,
    name: asset.name,
    title: asset.title,
    description: asset.description,
    coordinateSystem: "Right-handed Y-up, 1 unit = 1 meter",
    units: asset.units,
    files: manifestFiles,
    ...(asset.views.length > 0
      ? {
          views: asset.views.map((v) => ({
            name: v.name,
            eye: v.eye.map((n) => Number(n.toFixed(4))),
            target: v.target.map((n) => Number(n.toFixed(4))),
            fov: v.fov,
          })),
        }
      : {}),
    bytes: glbResult.glb.byteLength,
    sha256,
    bounds: {
      min: asset.bounds.min.map((v) => Number(v.toFixed(4))),
      max: asset.bounds.max.map((v) => Number(v.toFixed(4))),
      size: asset.bounds.size.map((v) => Number(v.toFixed(4))),
      center: asset.bounds.center.map((v) => Number(v.toFixed(4))),
    },
    stats: asset.stats,
    budget: asset.budget,
    checksPassed: checksOk,
    checks,
    materials: asset.materials.map((m) => {
      const hasMaps = m.maps.albedo !== null || m.maps.normal !== null || m.maps.orm !== null;
      return {
        name: m.name,
        color: m.colorHex,
        linear: m.linear.map((v) => Number(v.toFixed(5))) as Rgb,
        roughness: m.roughness,
        metallic: m.metallic,
        alpha: m.alpha,
        doubleSided: m.doubleSided,
        ...(m.emissiveHex ? { emissive: m.emissiveHex, emissiveStrength: m.emissiveStrength } : {}),
        ...(m.texture ? { texture: m.texture } : {}),
        ...(hasMaps
          ? {
              maps: {
                ...(m.maps.albedo ? { albedo: m.maps.albedo } : {}),
                ...(m.maps.normal ? { normal: m.maps.normal } : {}),
                ...(m.maps.orm ? { orm: m.maps.orm } : {}),
                ...(m.maps.normalScale !== 1 ? { normalScale: m.maps.normalScale } : {}),
              },
              mapSize: m.mapSize,
            }
          : {}),
      };
    }),
    ...(() => {
      const tex = textureSummary(asset);
      return tex.count > 0 ? { textures: tex } : {};
    })(),
    ...(() => {
      const rig = rigSummary(asset);
      return rig ? { rig } : {};
    })(),
    ...(asset.anchors && asset.anchors.length > 0
      ? {
          anchors: asset.anchors.map((a) => {
            const rot = quatToEulerXYZ(a.quat);
            return {
              name: a.name,
              path: a.path,
              pos: [round4(a.pos[0]), round4(a.pos[1]), round4(a.pos[2])] as [number, number, number],
              rot: [round4(rot[0]), round4(rot[1]), round4(rot[2])] as [number, number, number],
            };
          }),
        }
      : {}),
    hierarchy: manifestNode(asset, asset.root),
  };

  const manifestPath = path.join(outDir, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest) + "\n");
  files.manifest = manifestPath;

  const ok = checksOk && diagnosis.summary.errors === 0 && (comparison?.ok ?? true);

  timingsMs.total = Math.round(performance.now() - t0 + (opts.previewWallMs ?? 0));
  let report: Report | undefined;
  if (opts.report) {
    const s = performance.now();
    report = buildReport({
      asset,
      glbBytes: glbResult.glb.byteLength,
      checks,
      diagnosis,
      formats: formatInfo,
      comparison,
      timingsMs,
    });
    const reportPath = path.join(outDir, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify(report) + "\n");
    files.report = reportPath;
    manifestFiles.report = "report.json";
    timingsMs.report = Math.round(performance.now() - s);
    // Keep manifest's file list in sync with report.json.
    fs.writeFileSync(manifestPath, JSON.stringify(manifest) + "\n");
  }

  return {
    manifest,
    outDir,
    files,
    checksOk,
    ok,
    gremlins: diagnosis.gremlins,
    summary: diagnosis.summary,
    ...(comparison ? { comparison } : {}),
    ...(ascii !== undefined ? { ascii } : {}),
    ...(report ? { report } : {}),
    timingsMs,
  };
}

// ---------------------------------------------------------------------------
// `view` command: arbitrary angle / camera renders without a full build
// ---------------------------------------------------------------------------

export const VIEW_MODES: RenderMode[] = ["beauty", "wireframe", "normals", "albedo", "uv", "clay"];

export interface CustomViewOptions {
  outDir?: string;
  /** Square output edge in pixels (default 1024). */
  size?: number;
  /** One or more azimuths in degrees; default -35. Ignored with `camera`. */
  azimuths?: number[];
  elevation?: number;
  fov?: number;
  /** Recipe view preset name (from `views`). */
  camera?: string;
  mode?: RenderMode;
  ssaa?: number;
  fast?: boolean;
  noSsao?: boolean;
  /** Draw the studio ground + cast shadow in beauty mode (default true). */
  ground?: boolean;
  /** Lighting preset for beauty/clay views (default "studio"). */
  lighting?: LightingPreset;
  /** Exposure multiplier before ACES tone mapping (default 1). */
  exposure?: number;
}

export interface CustomViewFile {
  file: string;
  azimuth?: number;
  elevation?: number;
  camera?: string;
  ms: number;
}

export interface CustomViewResult {
  ok: boolean;
  name: string;
  outDir: string;
  width: number;
  height: number;
  files: CustomViewFile[];
  ms: number;
}

function viewAngleTag(az: number, el: number): string {
  return `az${Number(az.toFixed(2))}_el${Number(el.toFixed(2))}`;
}

export async function renderCustomViews(recipePath: string, opts: CustomViewOptions = {}): Promise<CustomViewResult> {
  const started = performance.now();
  const { spec } = await loadRecipe(recipePath);
  const asset = compileAsset(spec);
  const outDir = path.resolve(opts.outDir ?? path.join(process.cwd(), "out", asset.name));
  fs.mkdirSync(outDir, { recursive: true });
  const size = Math.max(64, Math.min(4096, Math.floor(opts.size ?? 1024)));
  const fast = opts.fast === true;
  const ssaa = Math.max(1, Math.min(4, Math.round(opts.ssaa ?? (fast ? 1 : 2))));
  const mode: RenderMode = opts.mode ?? "beauty";
  if (!VIEW_MODES.includes(mode)) throw new Error(`unknown mode "${mode}" (allowed: ${VIEW_MODES.join(", ")})`);
  if (opts.lighting !== undefined && !LIGHTING_PRESETS.includes(opts.lighting)) {
    throw new Error(`unknown lighting preset "${String(opts.lighting)}" (allowed: ${LIGHTING_PRESETS.join(", ")})`);
  }
  if (opts.exposure !== undefined && (!Number.isFinite(opts.exposure) || opts.exposure <= 0)) {
    throw new Error(`exposure must be a positive finite number, got ${String(opts.exposure)}`);
  }
  const pngLevel = fast ? 1 : 4;
  const prepared = prepareScene(asset);
  const files: CustomViewFile[] = [];
  const style: RenderStyle = {
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
  };

  const writeOne = (file: string, viewOpts: ViewOptions, meta: { azimuth?: number; elevation?: number; camera?: string }): void => {
    const s = performance.now();
    const img = renderViewPrepared(prepared, viewOpts);
    fs.writeFileSync(file, encodePng(img.width, img.height, img.rgba, pngLevel));
    files.push({ file, ...meta, ms: Math.round(performance.now() - s) });
  };

  if (opts.camera !== undefined) {
    const view = asset.views.find((v) => v.name === opts.camera);
    if (!view) {
      const avail = asset.views.map((v) => v.name).join(", ");
      throw new Error(`unknown camera "${opts.camera}" (${avail ? `recipe cameras: ${avail}` : "this recipe has no views presets"})`);
    }
    const fileName = `view_${view.name.replace(/[^a-zA-Z0-9_-]+/g, "_")}.png`;
    writeOne(
      path.join(outDir, fileName),
      {
        width: size,
        height: size,
        eye: view.eye,
        target: view.target,
        fov: view.fov,
        ssaa,
        ssao: (mode === "beauty" || mode === "clay") && !opts.noSsao,
        ground: opts.ground !== false && mode === "beauty",
        shadow: opts.ground !== false && mode === "beauty",
        mode,
        ...style,
      },
      { camera: view.name },
    );
  } else {
    const azimuths = opts.azimuths && opts.azimuths.length > 0 ? opts.azimuths : [-35];
    const elevation = opts.elevation ?? 19;
    const fov = opts.fov ?? 30;
    for (const azimuth of azimuths) {
      if (!Number.isFinite(azimuth)) throw new Error(`azimuth must be finite, got ${azimuth}`);
      if (!Number.isFinite(elevation) || !Number.isFinite(fov)) throw new Error("elevation and fov must be finite numbers");
      const fileName = `view_${viewAngleTag(azimuth, elevation)}.png`;
      writeOne(
        path.join(outDir, fileName),
        {
          width: size,
          height: size,
          azimuth,
          elevation: Math.max(-89, Math.min(89, elevation)),
          fov: Math.max(1, Math.min(179, fov)),
          fill: 0.86,
          ssaa,
          ssao: (mode === "beauty" || mode === "clay") && !opts.noSsao,
          ground: opts.ground !== false && mode === "beauty",
          shadow: opts.ground !== false && mode === "beauty",
          mode,
          ...style,
        },
        { azimuth, elevation },
      );
    }
  }
  return { ok: true, name: asset.name, outDir, width: size, height: size, files, ms: Math.round(performance.now() - started) };
}

export interface CheckOnlyResult {
  manifestName: string;
  checks: CheckResult[];
  checksOk: boolean;
  stats: AssetStats;
  glbBytes: number;
  gremlins: Gremlin[];
  summary: { errors: number; warnings: number; infos: number };
}

/** Compile + build + check in memory without writing files. */
export async function checkRecipe(recipePath: string): Promise<CheckOnlyResult> {
  const { spec } = await loadRecipe(recipePath);
  const asset = compileAsset(spec);
  const glbResult = buildGlb(asset);
  const checks = runChecks(asset, glbResult.glb);
  const diagnosis = diagnoseAsset(asset, glbResult.glb);
  return {
    manifestName: asset.name,
    checks,
    checksOk: checks.every((c) => c.ok),
    stats: asset.stats,
    glbBytes: glbResult.glb.byteLength,
    gremlins: diagnosis.gremlins,
    summary: diagnosis.summary,
  };
}
