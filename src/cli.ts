// Tideforge CLI: terse, agent-friendly commands with opt-in extras.

import * as path from "node:path";
import * as fs from "node:fs";
import {
  type BuildOptions,
  type BuildResult,
  type CustomViewOptions,
  type PreviewKind,
  VIEW_MODES,
  buildRecipe,
  checkRecipe,
  renderSinglePreview,
  renderCustomViews,
  renderViewsTileWorker,
  viewsTotalSize,
} from "./build.ts";
import { LIGHTING_PRESETS, type LightingPreset, type RenderMode } from "./render.ts";
import { FORMAT_NAMES, GENERATOR, type FormatName } from "./formats.ts";
import {
  type Comparison,
  type Gremlin,
  compareSnapshots,
  inspectFile,
  loadSnapshot,
} from "./diagnose.ts";
import { SKILLS, SKILL_NAMES, installSkills, runMcpServer, skillCatalog, skillInstallTargets } from "./mcp.ts";
import {
  addLesson,
  approveLesson,
  defaultStoreDir,
  evaluateLessons,
  lessonsPrompt,
  listLessons,
  rejectLesson,
  revertLessons,
} from "./learn.ts";
import { RefsError, fetchReferenceImages, refsOutputDir } from "./refs.ts";
import { TEMPLATE_NAMES, getTemplate, renderTemplate, templateCatalog } from "./templates.ts";

const HELP = `tideforge — fast procedural 3D asset builder

USAGE
  tideforge new [<template> <name>] [options]   Scaffold a realistic textured starter recipe
  tideforge quick <recipe.ts> [options]       Check + GLB + fast 1K views.png + inspect
  tideforge build <recipe.ts...> [options]    Build asset(s)
  tideforge view <recipe.ts> [options]        Render one angle or a recipe camera preset (PNG)
  tideforge inspect <file...> [--json] [--ascii]   Diagnose .glb .gltf .obj .stl .ply
  tideforge compare <before> <after> [--json]      Diff two builds (dir or manifest.json)
  tideforge check <recipe.ts...> [--json]          Compile + validate, write nothing
  tideforge mcp                                Start stdio MCP server
  tideforge skill [name] [--install [names...]]    List, print or install the 8 agent skills
  tideforge learn <list|add|eval|approve|reject|revert|prompt> [args]
                                               Gated lessons: add -> eval -> user approve -> prompt
  tideforge refs "<subject>" [options]         Fetch 4 web reference photos as one labeled 2K sheet (no API key)
  tideforge --help | --version

NEW OPTIONS
  (no args)              List starter templates
  <template> <name>      Write recipes/<name>.ts from template: ${TEMPLATE_NAMES.join(", ")}
  --out DIR              Recipe directory (default recipes)
  --quick                Build immediately with quick (adds 3 quick output lines)
  --json                 Print one compact JSON object

QUICK OPTIONS
  --out DIR              Output dir (default out/<name>)
  --against PATH         Compare with previous build dir or manifest.json (exit 1 on regression)
  --json                 Print one compact JSON object
  -q, --quiet            Print nothing (exit code only)

BUILD OPTIONS
  --out DIR              Output dir (default out/<name>)
  --format LIST          glb,gltf,obj,stl,ply or all (default glb)
  --preview LIST         views,hero,sheet,diag or all (default none; bare --preview = views)
  --views-size N         Four-angle views.png edge in px (default 2048, fast 1024)
  --ascii                Print compact ASCII preview
  --report               Write report.json (gremlins + fixes + timings)
  --against PATH         Compare with previous build dir or manifest.json
  --json                 Print one compact JSON object
  --fast                 Lower preview quality for speed
  --ssaa N               Supersampling 1-4 (default 2, fast 1)
  --hero-size N          Hero edge in pixels (default 1024, fast 512)
  --sheet-tile WxH       Preview tile size (default 560x400)
  --no-ssao              Disable ambient occlusion in beauty previews
  --lighting NAME        Lighting preset: studio, sun, overcast, dramatic
  --exposure N           Exposure multiplier 0.05-8 (default 1)
  --home DIR             Lessons store dir (default ~/.tideforge, or TIDEFORGE_HOME)
  -q, --quiet            Suppress stdout (exit code only)

VIEW OPTIONS
  --azimuth LIST         Azimuth(s) in degrees, comma list (default -35)
  --elevation N          Elevation in degrees (default 19)
  --fov N                Vertical FOV in degrees (default 30; presets use their own fov)
  --size N               Output edge in pixels 64-4096 (default 1024)
  --camera NAME          Use a recipe views preset (eye/target/fov)
  --mode MODE            beauty,wireframe,normals,albedo,uv,clay (default beauty)
  --out DIR              Output dir (default out/<name>)
  --no-ground            No studio ground/shadow in beauty mode
  --lighting NAME        Lighting preset: studio, sun, overcast, dramatic
  --exposure N           Exposure multiplier 0.05-8 (default 1)
  --fast                 ssaa 1 + faster PNG encoding

REFS OPTIONS
  --name SLUG            Folder under /tmp/tideforge-refs/ (default: slug of subject)
  --n N                  Number of photos on the sheet, 1-12 (default 4)
  --out DIR              Exact output folder
  --again                Skip photos already shown here and pull a fresh batch

EXIT CODES  0 ok  ·  1 asset/check/regression failure  ·  2 usage or IO error
`;

class UsageError extends Error {}

// How the CLI was invoked, so `next:` hints can be copy-pasted: from a source checkout
// (`node src/cli.ts ...`) or as the tiny binary / npm bin (`tideforge ...`).
function cliPrefix(): string {
  const entry = String(process.argv[1] ?? "").replace(/\\/g, "/");
  return /(^|\/)src\/cli\.ts$/.test(entry) ? "node src/cli.ts" : "tideforge";
}
const CLI_PREFIX = cliPrefix();

const PREVIEW_ALIASES: Record<string, PreviewKind[]> = {
  views: ["views"],
  hero: ["hero"],
  sheet: ["sheet"],
  diag: ["diag"],
  diagnostics: ["diag"],
  all: ["views", "hero", "sheet", "diag"],
};

function parseList<T extends string>(value: string, allowed: readonly T[], label: string): T[] {
  const out: T[] = [];
  for (const raw of value.split(",")) {
    const item = raw.trim().toLowerCase();
    if (!item) continue;
    if (!allowed.includes(item as T)) throw new UsageError(`${label}: unknown value "${item}" (allowed: ${allowed.join(", ")})`);
    if (!out.includes(item as T)) out.push(item as T);
  }
  return out;
}

function parseFormats(value: string): FormatName[] {
  if (value.trim().toLowerCase() === "all") return [...FORMAT_NAMES];
  return parseList(value, FORMAT_NAMES, "--format");
}

function parsePreviews(value: string): PreviewKind[] {
  if (value.trim().toLowerCase() === "all") return PREVIEW_ALIASES.all;
  const out: PreviewKind[] = [];
  for (const raw of value.split(",")) {
    const item = raw.trim().toLowerCase();
    if (!item) continue;
    const mapped = PREVIEW_ALIASES[item];
    if (!mapped) throw new UsageError(`--preview: unknown value "${item}" (allowed: views, hero, sheet, diag, all)`);
    for (const p of mapped) if (!out.includes(p)) out.push(p);
  }
  return out;
}

interface Parsed {
  command: string;
  args: string[];
  flags: Record<string, string | boolean>;
}

function parseArgv(argv: string[]): Parsed {
  const booleanFlags = new Set(["help", "version", "json", "ascii", "report", "fast", "no-ssao", "no-ground", "quiet", "no-preview", "install", "quick", "again"]);
  const valueFlags = new Set(["out", "format", "preview", "against", "ssaa", "hero-size", "hero-ssaa", "sheet-tile", "views-size", "tile-size", "home", "azimuth", "elevation", "fov", "size", "camera", "mode", "name", "n", "lighting", "exposure"]);
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h") { flags.help = true; continue; }
    if (a === "-v") { flags.version = true; continue; }
    if (a === "-q") { flags.quiet = true; continue; }
    if (!a.startsWith("-")) { positional.push(a); continue; }
    const eq = a.indexOf("=");
    const name = (eq >= 0 ? a.slice(2, eq) : a.slice(2)).toLowerCase();
    if (booleanFlags.has(name) && eq < 0) {
      flags[name] = true;
    } else if (valueFlags.has(name)) {
      if (eq >= 0) {
        const v = a.slice(eq + 1);
        if (v === "") throw new UsageError(`--${name} requires a value`);
        flags[name] = v;
      } else {
        const next = argv[i + 1];
        if (name === "preview" && (next === undefined || next.startsWith("-"))) {
          flags.preview = "views";
        } else {
          if (next === undefined) throw new UsageError(`--${name} requires a value`);
          if (name === "preview" && !/^(views|hero|sheet|diag|diagnostics|all)(,(views|hero|sheet|diag|diagnostics|all))*$/i.test(next)) {
            // Bare --preview followed by a recipe path: default to the four-angle sheet.
            flags.preview = "views";
          } else {
            flags[name] = next;
            i++;
          }
        }
      }
    } else {
      throw new UsageError(`Unknown option: ${a}`);
    }
  }
  const command = positional.shift() ?? "";
  return { command, args: positional, flags };
}

function intFlag(v: string | boolean | undefined, name: string, min: number, max: number): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new UsageError(`--${name} must be an integer ${min}..${max}, got ${v}`);
  return n;
}

function lightingFlag(v: string | boolean | undefined): LightingPreset | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") throw new UsageError("--lighting needs a preset name");
  const p = v.toLowerCase() as LightingPreset;
  if (!LIGHTING_PRESETS.includes(p)) {
    throw new UsageError(`--lighting: unknown preset "${v}" (allowed: ${LIGHTING_PRESETS.join(", ")})`);
  }
  return p;
}

function exposureFlag(v: string | boolean | undefined): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.05 || n > 8) throw new UsageError(`--exposure must be a number 0.05..8, got ${v}`);
  return n;
}

function fmtInt(n: number): string {
  return Math.round(n).toString();
}

function fmtKB(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)}MB` : `${(bytes / 1024).toFixed(1)}KB`;
}

function disp(p: string): string {
  const rel = path.relative(process.cwd(), p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : p;
}

function gremlinLine(g: Gremlin): string {
  const label = g.severity === "error" ? "err" : g.severity === "warning" ? "warn" : "info";
  const count = g.count > 1 ? `×${g.count}` : "";
  return `${label} ${g.code}${count} ${g.id}: ${g.detail} | fix: ${g.fix}`;
}

function printGremlins(gremlins: Gremlin[], includeInfo = false): void {
  for (const g of gremlins) {
    if (g.severity === "info" && !includeInfo) continue;
    console.log(gremlinLine(g));
  }
}

function comparisonLines(c: Comparison): string[] {
  const out: string[] = [];
  const delta = (label: string, d: [number, number, number], unit = ""): void => {
    if (d[0] === d[1]) return;
    const sign = d[2] > 0 ? "+" : "";
    out.push(`  ${label} ${d[0]} → ${d[1]} (${sign}${d[2]}${unit})`);
  };
  const heading = c.ok ? "ok" : "REGRESSION";
  out.push(`${heading} compare ${c.against}`);
  if (!c.ok) out.push(`  newly failing: ${c.checks.newlyFailing.join(", ")}`);
  if (c.checks.newlyPassing.length > 0) out.push(`  newly passing: ${c.checks.newlyPassing.join(", ")}`);
  delta("bytes", c.delta.bytes);
  delta("triangles", c.delta.triangles);
  delta("vertices", c.delta.vertices);
  delta("parts", c.delta.parts);
  delta("materials", c.delta.materials);
  delta("nodes", c.delta.nodes);
  const bd = c.bounds.delta;
  if (bd.some((v) => Math.abs(v) > 0.001)) {
    out.push(`  bounds ${c.bounds.before.join("×")} → ${c.bounds.after.join("×")} (${bd.map((v) => (v > 0 ? "+" : "") + v).join(" / ")})`);
  }
  if (c.parts.added.length > 0) out.push(`  +parts ${c.parts.added.join(", ")}`);
  if (c.parts.removed.length > 0) out.push(`  -parts ${c.parts.removed.join(", ")}`);
  if (c.parts.changed.length > 0) {
    const items = c.parts.changed.slice(0, 6).map(([name, a, b]) => `${name} ${a}→${b}`);
    if (c.parts.changedCount > items.length) items.push(`+${c.parts.changedCount - items.length} more`);
    out.push(`  ~parts ${items.join(", ")}`);
  }
  if (c.materials.added.length > 0) out.push(`  +materials ${c.materials.added.join(", ")}`);
  if (c.materials.removed.length > 0) out.push(`  -materials ${c.materials.removed.join(", ")}`);
  return out;
}

function buildSummaryJson(res: BuildResult): Record<string, unknown> {
  const rel = (p: string): string => disp(p);
  const files: Record<string, string | string[]> = {};
  if (res.files.glb) files.glb = rel(res.files.glb);
  if (res.files.gltf) files.gltf = rel(res.files.gltf);
  if (res.files.obj) files.obj = rel(res.files.obj);
  if (res.files.stl) files.stl = rel(res.files.stl);
  if (res.files.ply) files.ply = rel(res.files.ply);
  if (res.files.views) files.views = rel(res.files.views);
  if (res.files.hero) files.hero = rel(res.files.hero);
  if (res.files.sheet) files.sheet = rel(res.files.sheet);
  if (res.files.diagnostics) files.diag = rel(res.files.diagnostics);
  if (res.files.report) files.report = rel(res.files.report);
  files.manifest = rel(res.files.manifest);
  const m = res.manifest;
  return {
    ok: res.ok,
    name: m.name,
    out: disp(res.outDir),
    files,
    stats: {
      triangles: m.stats.triangles,
      vertices: m.stats.vertices,
      parts: m.stats.parts,
      materials: m.stats.materials,
    },
    glbBytes: m.bytes,
    sha256: m.sha256,
    bounds: m.bounds.size,
    checksOk: res.checksOk,
    checks: m.checks.filter((c) => !c.ok).map((c) => ({ id: c.id, detail: c.detail })),
    summary: res.summary,
    gremlins: res.gremlins,
    ...(res.comparison ? { comparison: res.comparison } : {}),
    ...(res.ascii !== undefined ? { ascii: res.ascii } : {}),
    timingsMs: res.timingsMs,
  };
}

async function cmdBuild(parsed: Parsed): Promise<number> {
  const { args: recipes, flags } = parsed;
  if (recipes.length === 0) throw new UsageError("build needs at least one recipe path");
  const opts: BuildOptions = { formats: ["glb"], preview: [] };
  if (typeof flags.out === "string") opts.outDir = flags.out;
  if (typeof flags.format === "string") opts.formats = parseFormats(flags.format);
  if (flags.preview !== undefined) opts.preview = flags.preview === true ? ["views"] : parsePreviews(String(flags.preview));
  if (flags.ascii) opts.ascii = true;
  if (flags.report) opts.report = true;
  if (flags.fast) opts.fast = true;
  if (flags["no-ssao"]) opts.noSsao = true;
  const lighting = lightingFlag(flags.lighting);
  if (lighting !== undefined) opts.lighting = lighting;
  const exposure = exposureFlag(flags.exposure);
  if (exposure !== undefined) opts.exposure = exposure;
  if (typeof flags.against === "string") opts.against = flags.against;
  const ssaa = intFlag(flags.ssaa, "ssaa", 1, 4);
  if (ssaa !== undefined) opts.ssaa = ssaa;
  const heroSize = intFlag(flags["hero-size"], "hero-size", 128, 4096);
  if (heroSize !== undefined) opts.heroSize = heroSize;
  const viewsSize = intFlag(flags["views-size"], "views-size", 512, 4096);
  if (viewsSize !== undefined) opts.viewsSize = viewsSize;
  const heroSsaa = intFlag(flags["hero-ssaa"], "hero-ssaa", 1, 4);
  if (heroSsaa !== undefined) opts.heroSsaa = heroSsaa;
  if (typeof flags["sheet-tile"] === "string") {
    const m = /^(\d+)[x×](\d+)$/.exec(flags["sheet-tile"]);
    if (!m) throw new UsageError(`--sheet-tile must look like 560x400, got ${flags["sheet-tile"]}`);
    opts.sheetTile = [Number(m[1]), Number(m[2])];
  }

  let allOk = true;
  for (const recipe of recipes) {
    const started = Date.now();
    try {
      const outDir = opts.outDir
        ? recipes.length > 1
          ? path.join(opts.outDir, path.basename(recipe).replace(/\.[^.]+$/, ""))
          : opts.outDir
        : undefined;
      const res = await buildRecipe(recipe, { ...opts, ...(outDir ? { outDir } : {}) });
      if (!res.ok) allOk = false;
      if (flags.quiet) {
        if (!res.ok) printGremlins(res.gremlins);
        continue;
      }
      if (flags.json) {
        console.log(JSON.stringify(buildSummaryJson(res)));
        continue;
      }
      const m = res.manifest;
      const secs = ((Date.now() - started) / 1000).toFixed(2);
      const primary = res.files.glb ?? res.files.gltf ?? res.files.obj ?? res.files.stl ?? res.files.ply ?? res.files.manifest;
      console.log(
        `${res.ok ? "ok" : "FAIL"} ${m.name} ${fmtInt(m.stats.triangles)}t ${fmtInt(m.stats.vertices)}v ${fmtKB(m.bytes)} ${secs}s → ${disp(primary)}`,
      );
      const outputs: string[] = [];
      for (const key of ["glb", "gltf", "obj", "stl", "ply", "views", "hero", "sheet", "diagnostics", "report"] as const) {
        const p = (res.files as Record<string, string | undefined>)[key];
        if (p && key !== (res.files.glb ? "glb" : res.files.gltf ? "gltf" : res.files.obj ? "obj" : res.files.stl ? "stl" : "ply")) {
          outputs.push(path.relative(res.outDir, p));
        }
      }
      if (outputs.length > 0) console.log(`out ${disp(res.outDir)}: ${outputs.join(" ")}`);
      printGremlins(res.gremlins);
      if (res.comparison) for (const line of comparisonLines(res.comparison)) console.log(line);
      if (res.ascii !== undefined) console.log(res.ascii);
    } catch (err) {
      allOk = false;
      console.error(`err ${recipe}: ${(err as Error).message}`);
      if (process.env.TIDEFORGE_DEBUG) console.error((err as Error).stack);
    }
  }
  return allOk ? 0 : 1;
}

async function cmdView(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  if (args.length !== 1) throw new UsageError("view needs exactly one recipe path");
  const recipe = args[0];
  const opts: CustomViewOptions = {};
  if (typeof flags.out === "string") opts.outDir = flags.out;
  if (flags.fast) opts.fast = true;
  if (flags["no-ssao"]) opts.noSsao = true;
  if (flags["no-ground"]) opts.ground = false;
  const lighting = lightingFlag(flags.lighting);
  if (lighting !== undefined) opts.lighting = lighting;
  const exposure = exposureFlag(flags.exposure);
  if (exposure !== undefined) opts.exposure = exposure;
  const size = intFlag(flags.size, "size", 64, 4096);
  if (size !== undefined) opts.size = size;
  const ssaa = intFlag(flags.ssaa, "ssaa", 1, 4);
  if (ssaa !== undefined) opts.ssaa = ssaa;
  if (typeof flags.azimuth === "string") {
    const azimuths: number[] = [];
    for (const raw of flags.azimuth.split(",")) {
      const t = raw.trim();
      if (!t) continue;
      const n = Number(t);
      if (!Number.isFinite(n)) throw new UsageError(`--azimuth must be degree number(s), got "${t}"`);
      azimuths.push(n);
    }
    if (azimuths.length === 0) throw new UsageError("--azimuth needs at least one number");
    opts.azimuths = azimuths;
  }
  if (typeof flags.elevation === "string") {
    const n = Number(flags.elevation);
    if (!Number.isFinite(n) || n < -89 || n > 89) throw new UsageError("--elevation must be a number -89..89");
    opts.elevation = n;
  }
  if (typeof flags.fov === "string") {
    const n = Number(flags.fov);
    if (!Number.isFinite(n) || n <= 0 || n >= 180) throw new UsageError("--fov must be a number between 0 and 180");
    opts.fov = n;
  }
  if (typeof flags.camera === "string") opts.camera = flags.camera;
  if (opts.camera !== undefined && opts.azimuths !== undefined) throw new UsageError("use either --camera or --azimuth, not both");
  if (typeof flags.mode === "string") {
    const m = flags.mode.toLowerCase();
    if (!VIEW_MODES.includes(m as RenderMode)) {
      throw new UsageError(`--mode: unknown value "${flags.mode}" (allowed: ${VIEW_MODES.join(", ")})`);
    }
    opts.mode = m as RenderMode;
  }
  try {
    const res = await renderCustomViews(recipe, opts);
    if (flags.quiet) return 0;
    if (flags.json) {
      console.log(JSON.stringify(res));
      return 0;
    }
    for (const f of res.files) {
      const meta = f.camera !== undefined ? `camera ${f.camera}` : `az ${f.azimuth} el ${f.elevation}`;
      console.log(`ok ${res.name} view ${meta} ${res.width}x${res.height} ${(f.ms / 1000).toFixed(2)}s → ${disp(f.file)}`);
    }
    return 0;
  } catch (err) {
    console.error(`err ${recipe}: ${(err as Error).message}`);
    if (process.env.TIDEFORGE_DEBUG) console.error((err as Error).stack);
    return 1;
  }
}

async function cmdCheck(parsed: Parsed): Promise<number> {
  const { args: recipes, flags } = parsed;
  if (recipes.length === 0) throw new UsageError("check needs at least one recipe path");
  let allOk = true;
  for (const recipe of recipes) {
    try {
      const res = await checkRecipe(recipe);
      if (!res.checksOk || res.summary.errors > 0) allOk = false;
      if (flags.quiet) continue;
      if (flags.json) {
        console.log(JSON.stringify(res));
        continue;
      }
      console.log(
        `${res.checksOk && res.summary.errors === 0 ? "ok" : "FAIL"} ${res.manifestName} ${fmtInt(res.stats.triangles)}t ${fmtInt(res.stats.vertices)}v ${fmtKB(res.glbBytes)}`,
      );
      printGremlins(res.gremlins);
      if (process.env.TIDEFORGE_DEBUG) for (const c of res.checks) console.log(`  ${c.ok ? "PASS" : "FAIL"} ${c.id} ${c.detail}`);
    } catch (err) {
      allOk = false;
      console.error(`err ${recipe}: ${(err as Error).message}`);
    }
  }
  return allOk ? 0 : 1;
}

async function cmdInspect(parsed: Parsed): Promise<number> {
  const { args: files, flags } = parsed;
  if (files.length === 0) throw new UsageError("inspect needs at least one file path");
  let allOk = true;
  for (const file of files) {
    if (!fs.existsSync(file)) {
      console.error(`err ${file}: file not found`);
      allOk = false;
      continue;
    }
    try {
      const withAscii = Boolean(flags.ascii);
      const res = inspectFile(file, { ascii: withAscii });
      if (!res.ok) allOk = false;
      if (flags.quiet) continue;
      if (flags.json) {
        console.log(JSON.stringify({ ...res, file: disp(res.file) }));
        continue;
      }
      const b = res.bounds ? ` bounds ${res.bounds.size.map((v) => Number(v.toFixed(2))).join("×")}` : "";
      const name = res.name ? ` ${res.name}` : "";
      const rigInfo = res.rig ? ` rig ${res.rig.bones}b/${res.rig.skinnedParts}s/${res.rig.maxInfluences}i` : "";
      console.log(
        `${res.ok ? "ok" : "FAIL"} ${path.basename(res.file)}${name} ${res.format} ${fmtKB(res.bytes)} ${fmtInt(res.stats.triangles)}t ${fmtInt(res.stats.vertices)}v ${res.stats.parts}p${res.stats.nodes !== undefined ? ` ${res.stats.nodes}n` : ""} ${res.stats.materials}m${rigInfo}${b}`,
      );
      printGremlins(res.gremlins, Boolean(flags.json));
      if (res.ascii !== undefined) console.log(res.ascii);
    } catch (err) {
      console.error(`err ${file}: ${(err as Error).message}`);
      allOk = false;
    }
  }
  return allOk ? 0 : 1;
}

async function cmdCompare(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  if (args.length !== 2) throw new UsageError("compare needs two paths: <before> <after>");
  let before, after;
  try {
    before = loadSnapshot(args[0]);
    after = loadSnapshot(args[1]);
  } catch (err) {
    console.error(`err ${(err as Error).message}`);
    return 2;
  }
  const cmp = compareSnapshots(before.snapshot, after.snapshot, args[0]);
  if (flags.quiet) return cmp.ok ? 0 : 1;
  if (flags.json) {
    console.log(JSON.stringify(cmp));
  } else {
    for (const line of comparisonLines(cmp)) console.log(line);
  }
  return cmp.ok ? 0 : 1;
}

async function cmdMcp(): Promise<number> {
  await runMcpServer();
  return 0;
}

async function cmdRefs(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  const query = args.join(" ").trim();
  if (!query) throw new UsageError('refs needs a search phrase, e.g. "storm lantern"');
  const n = intFlag(flags.n, "n", 1, 12) ?? 4;
  const name = typeof flags.name === "string" ? flags.name : "";
  const out = typeof flags.out === "string" ? flags.out : undefined;
  const again = flags.again === true;
  try {
    const res = await fetchReferenceImages({ query, name, n, out, again });
    const count = res.count === res.requested ? `${res.count}` : `${res.count}/${res.requested}`;
    console.log(`ok ${count} reference photo${res.count === 1 ? "" : "s"} → ${res.outDir}`);
    console.log(`  refs.png 2048x2048 (numbered 1-${res.count}) + ${res.files.join(" ")} + sources.txt`);
    console.log("next: open refs.png once (one vision input), then write the REFERENCE block; if the batch is weak, rerun refs --again");
    return 0;
  } catch (err) {
    if (!(err instanceof RefsError)) throw err;
    console.error(`err ${err.message}`);
    if (err.kind === "empty") {
      console.error("next: try a shorter/different search phrase, or use your browser/web-search image tools");
    } else if (err.kind === "exhausted") {
      console.error("next: try a different search phrase or --name folder, or delete .seen.json there to restart");
    } else {
      const fallbackDir = refsOutputDir({ query, name, out });
      console.error(`next: use your browser/web-search image tools, or curl a known image URL into ${fallbackDir}`);
    }
    return 1;
  }
}

async function cmdSkill(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  if (flags.install) {
    const names = args.length > 0 ? args : [...SKILL_NAMES];
    for (const n of names) {
      if (!SKILLS[n]) throw new UsageError(`unknown skill "${n}" (allowed: ${SKILL_NAMES.join(", ")})`);
    }
    const home = typeof flags.home === "string" ? flags.home : undefined;
    const targets = skillInstallTargets(home);
    installSkills(targets, names);
    if (!flags.quiet) {
      for (const t of targets) {
        console.log(`installed ${t.agent} ${names.length} skill${names.length === 1 ? "" : "s"} → ${t.dir}`);
      }
    }
    return 0;
  }
  if (args.length > 0) {
    if (args.length > 1) throw new UsageError("skill takes at most one skill name");
    const name = args[0];
    const skill = SKILLS[name];
    if (!skill) throw new UsageError(`unknown skill "${name}" (allowed: ${SKILL_NAMES.join(", ")})`);
    process.stdout.write(skill.content);
    return 0;
  }
  const catalog = skillCatalog();
  if (flags.json) {
    console.log(JSON.stringify(catalog));
    return 0;
  }
  if (!flags.quiet) {
    console.log(`Tideforge skills (${catalog.length}) — tideforge skill <name> · tideforge skill --install [names...]`);
    for (const s of catalog) console.log(`${s.name.padEnd(20)} ${String(s.lines).padStart(3)}L  ${s.description}`);
  }
  return 0;
}

async function cmdNew(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  if (args.length === 0) {
    const catalog = templateCatalog();
    if (flags.json) {
      console.log(JSON.stringify(catalog));
      return 0;
    }
    if (!flags.quiet) {
      console.log(`Tideforge templates (${catalog.length}) — tideforge new <template> <name> [--quick]`);
      for (const t of catalog) console.log(`${t.name.padEnd(10)} ${t.summary}`);
    }
    return 0;
  }
  if (args.length !== 2) throw new UsageError("new needs <template> <name> (templates: " + TEMPLATE_NAMES.join(", ") + ")");
  const [templateName, rawName] = args;
  if (!getTemplate(templateName)) throw new UsageError(`unknown template "${templateName}" (allowed: ${TEMPLATE_NAMES.join(", ")})`);
  const name = rawName.replace(/\.ts$/, "");
  let source: string;
  try {
    source = renderTemplate(templateName, name);
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
  const dir = typeof flags.out === "string" ? flags.out : "recipes";
  const file = path.join(dir, `${name}.ts`);
  if (fs.existsSync(file)) throw new UsageError(`recipe already exists: ${disp(file)} (edit it or choose another name)`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, source);

  const quickFlags: Record<string, string | boolean> = {};
  if (flags.json) quickFlags.json = true;
  if (flags.quiet) quickFlags.quiet = true;
  if (flags.quick) {
    if (!flags.quiet && !flags.json) console.log(`new ${disp(file)} (${templateName} template)`);
    return await cmdQuick({ command: "quick", args: [file], flags: quickFlags });
  }
  if (flags.quiet) return 0;
  if (flags.json) {
    console.log(JSON.stringify({ ok: true, template: templateName, name, file: disp(file), next: `${CLI_PREFIX} quick ${disp(file)}` }));
    return 0;
  }
  console.log(`new ${disp(file)} (${templateName} template) · next: ${CLI_PREFIX} quick ${disp(file)}`);
  return 0;
}

function mergeGremlins(primary: Gremlin[], extra: Gremlin[]): Gremlin[] {
  const seen = new Set(primary.map((g) => `${g.code}|${g.id}|${g.detail}`));
  const out = [...primary];
  for (const g of extra) {
    const key = `${g.code}|${g.id}|${g.detail}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(g);
    }
  }
  return out;
}

async function cmdQuick(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  if (args.length !== 1) throw new UsageError("quick needs exactly one recipe path");
  const recipe = args[0];
  if (!fs.existsSync(recipe)) throw new UsageError(`recipe not found: ${recipe}`);
  if (typeof flags.against === "string" && !fs.existsSync(flags.against)) {
    throw new UsageError(`--against path not found: ${flags.against}`);
  }
  const quiet = Boolean(flags.quiet);
  const asJson = Boolean(flags.json);
  const opts: BuildOptions = { formats: ["glb"], preview: ["views"], fast: true };
  if (typeof flags.out === "string") opts.outDir = flags.out;
  if (typeof flags.against === "string") opts.against = flags.against;
  const started = Date.now();

  let res: BuildResult;
  try {
    res = await buildRecipe(recipe, opts);
  } catch (err) {
    const message = (err as Error).message;
    if (quiet) return 1;
    if (asJson) {
      console.log(JSON.stringify({ ok: false, recipe: disp(recipe), error: message }));
      return 1;
    }
    console.log(`err ${recipe}: ${message}`);
    console.log(`next: fix the recipe error, then rerun ${CLI_PREFIX} quick ${recipe}`);
    return 1;
  }

  let inspectOk = true;
  let inspectGremlins: Gremlin[] = [];
  if (res.files.glb) {
    try {
      const ins = inspectFile(res.files.glb);
      inspectOk = ins.ok;
      inspectGremlins = ins.gremlins;
    } catch (err) {
      inspectOk = false;
      inspectGremlins = [{
        code: "TF003", id: "broken-container", severity: "error", title: "GLB inspection failed",
        detail: (err as Error).message, fix: "Rebuild with tideforge build; do not hand-edit outputs.", count: 1,
      } as Gremlin];
    }
  }

  const gremlins = mergeGremlins(res.gremlins, inspectGremlins);
  const ok = res.ok && inspectOk;
  const m = res.manifest;
  const comparison = res.comparison;
  const errors = gremlins.filter((g) => g.severity === "error");
  const warnings = gremlins.filter((g) => g.severity === "warning");
  const viewsFile = res.files.views ?? path.join(res.outDir, "views.png");

  let next: string;
  if (errors.length > 0) {
    const g = errors[0];
    next = `fix ${g.code} ${g.id} — ${g.fix} · then rerun ${CLI_PREFIX} quick ${recipe}`;
  } else if (comparison && !comparison.ok) {
    const ids = comparison.checks.newlyFailing.slice(0, 3).join(", ");
    next = `fix regression${ids ? ` (${ids})` : ""} vs ${flags.against} · then rerun ${CLI_PREFIX} quick ${recipe}`;
  } else if (!ok) {
    next = `inspect ${res.files.glb ? disp(res.files.glb) : recipe} for the failing check, then rerun ${CLI_PREFIX} quick ${recipe}`;
  } else {
    next = `open ${disp(viewsFile)} and compare with the reference; fix the biggest mismatch, then rerun ${CLI_PREFIX} quick ${recipe}`;
  }

  if (quiet) return ok ? 0 : 1;
  if (asJson) {
    console.log(JSON.stringify({
      ok,
      name: m.name,
      recipe: disp(path.resolve(recipe)),
      out: disp(res.outDir),
      files: {
        glb: res.files.glb ? disp(res.files.glb) : undefined,
        views: res.files.views ? disp(res.files.views) : undefined,
        manifest: disp(res.files.manifest),
      },
      stats: { triangles: m.stats.triangles, vertices: m.stats.vertices, parts: m.stats.parts, materials: m.stats.materials },
      glbBytes: m.bytes,
      bounds: m.bounds.size,
      checksOk: res.checksOk,
      inspectOk,
      summary: res.summary,
      gremlins,
      ...(comparison ? { comparison } : {}),
      next,
      ms: Date.now() - started,
    }));
    return ok ? 0 : 1;
  }

  const secs = ((Date.now() - started) / 1000).toFixed(2);
  const cmpNote = comparison ? (comparison.ok ? " · compare ok" : " · REGRESSION") : "";
  console.log(
    `${ok ? "ok" : "FAIL"} ${m.name} ${fmtInt(m.stats.triangles)}t ${fmtInt(m.stats.vertices)}v ${fmtKB(m.bytes)} ${m.stats.parts}p ${m.stats.materials}m ${secs}s${cmpNote} → ${disp(res.outDir)}`,
  );
  const viewsSize = viewsTotalSize(opts);
  console.log(
    `out ${res.files.glb ? disp(res.files.glb) : "(no glb)"} + ${disp(viewsFile)} (${viewsSize}px fast)${warnings.length > 0 ? ` · ${warnings.length} warn` : ""}`,
  );
  if (comparison) for (const line of comparisonLines(comparison)) console.log(line);
  printGremlins(gremlins);
  console.log(`next: ${next}`);
  return ok ? 0 : 1;
}

async function cmdLearn(parsed: Parsed): Promise<number> {
  const { args, flags } = parsed;
  const action = args[0] ?? "list";
  const dir = typeof flags.home === "string" ? flags.home : defaultStoreDir();
  const asJson = Boolean(flags.json);
  try {
    if (action === "list") {
      const l = listLessons(dir);
      if (asJson) {
        console.log(JSON.stringify(l));
        return 0;
      }
      console.log(`v${l.version} dir=${dir}`);
      for (const x of l.active) console.log(`active ${x.id} ${x.rule}`);
      for (const x of l.candidates) {
        const ev = x.eval ? (x.eval.passed ? "passed" : "failed") : "pending";
        console.log(`candidate ${x.id} [${ev}] ${x.rule}`);
      }
      if (l.active.length === 0 && l.candidates.length === 0) console.log("(no lessons)");
      return 0;
    }
    if (action === "add") {
      const rule = args.slice(1).join(" ");
      if (!rule.trim()) throw new UsageError('learn add needs a rule: tideforge learn add "avoid naked edges ..."');
      const lesson = addLesson(rule, dir);
      console.log(`candidate ${lesson.id}: ${lesson.rule} (run: tideforge learn eval)`);
      return 0;
    }
    if (action === "eval") {
      const summary = await evaluateLessons(dir, args.slice(1));
      if (asJson) {
        console.log(JSON.stringify(summary));
      } else if (summary.candidates.length === 0) {
        console.log(`ok eval ${summary.total} checks (no pending candidates)`);
      } else {
        console.log(`${summary.passed ? "ok" : "FAIL"} eval ${summary.total} checks · ${summary.candidates.map((c) => `${c.id}:${c.passed ? "pass" : "fail"}`).join(" ")}`);
        for (const f of summary.failed) console.log(`  fail ${f}`);
      }
      return summary.passed ? 0 : 1;
    }
    if (action === "approve") {
      const id = args[1];
      if (!id) throw new UsageError("learn approve needs a lesson id");
      const res = approveLesson(id, dir);
      console.log(`approved ${res.lesson.id} → v${res.version} (revert: tideforge learn revert ${res.version - 1})`);
      return 0;
    }
    if (action === "reject") {
      const id = args[1];
      if (!id) throw new UsageError("learn reject needs a lesson id");
      const res = rejectLesson(id, dir);
      console.log(`rejected ${res.id}`);
      return 0;
    }
    if (action === "revert") {
      const version = Number(args[1]);
      if (!Number.isInteger(version) || version < 0) throw new UsageError("learn revert needs a version number");
      const res = revertLessons(version, dir);
      console.log(`reverted to v${version} → v${res.version} (${res.active.length} active)`);
      return 0;
    }
    if (action === "prompt") {
      const text = lessonsPrompt(dir);
      if (text) console.log(text);
      return 0;
    }
    throw new UsageError(`unknown learn action "${action}" (list, add, eval, approve, reject, revert, prompt)`);
  } catch (err) {
    if (err instanceof UsageError) throw err;
    console.error(`err ${(err as Error).message}`);
    return 1;
  }
}

async function main(): Promise<number> {
  let parsed: Parsed;
  try {
    parsed = parseArgv(process.argv.slice(2));
    if (parsed.flags.help || process.argv.length <= 2) {
      console.log(HELP);
      return 0;
    }
    if (parsed.flags.version) {
      console.log(GENERATOR);
      return 0;
    }
    switch (parsed.command) {
      case "new":
        return await cmdNew(parsed);
      case "build":
        return await cmdBuild(parsed);
      case "view":
        return await cmdView(parsed);
      case "check":
        return await cmdCheck(parsed);
      case "inspect":
        return await cmdInspect(parsed);
      case "compare":
        return await cmdCompare(parsed);
      case "mcp":
        return await cmdMcp();
      case "skill":
        return await cmdSkill(parsed);
      case "quick":
        return await cmdQuick(parsed);
      case "learn":
        return await cmdLearn(parsed);
      case "refs":
        return await cmdRefs(parsed);
      case "__preview": {
        // Internal worker entry used by buildRecipe to render previews in parallel.
        const [recipe, kind] = parsed.args;
        if (!recipe || (kind !== "views" && kind !== "hero" && kind !== "sheet" && kind !== "diag")) {
          throw new UsageError("__preview needs <recipe> <views|hero|sheet|diag>");
        }
        const opts: BuildOptions = {};
        if (typeof parsed.flags.out === "string") opts.outDir = parsed.flags.out;
        if (parsed.flags.fast) opts.fast = true;
        if (parsed.flags["no-ssao"]) opts.noSsao = true;
        const lighting = lightingFlag(parsed.flags.lighting);
        if (lighting !== undefined) opts.lighting = lighting;
        const exposure = exposureFlag(parsed.flags.exposure);
        if (exposure !== undefined) opts.exposure = exposure;
        const ssaa = intFlag(parsed.flags.ssaa, "ssaa", 1, 4);
        if (ssaa !== undefined) opts.ssaa = ssaa;
        const heroSize = intFlag(parsed.flags["hero-size"], "hero-size", 128, 4096);
        if (heroSize !== undefined) opts.heroSize = heroSize;
        const viewsSize = intFlag(parsed.flags["views-size"], "views-size", 512, 4096);
        if (viewsSize !== undefined) opts.viewsSize = viewsSize;
        const heroSsaa = intFlag(parsed.flags["hero-ssaa"], "hero-ssaa", 1, 4);
        if (heroSsaa !== undefined) opts.heroSsaa = heroSsaa;
        if (typeof parsed.flags["sheet-tile"] === "string") {
          const m = /^(\d+)[x×](\d+)$/.exec(parsed.flags["sheet-tile"]);
          if (!m) throw new UsageError(`--sheet-tile must look like 560x400, got ${parsed.flags["sheet-tile"]}`);
          opts.sheetTile = [Number(m[1]), Number(m[2])];
        }
        await renderSinglePreview(recipe, kind, opts);
        return 0;
      }
      case "__views_tile": {
        // Internal worker entry: render one tile of the four-angle sheet to raw RGBA.
        const [recipe, indexRaw] = parsed.args;
        const index = Number(indexRaw);
        if (!recipe || !Number.isInteger(index) || index < 0 || index > 3) {
          throw new UsageError("__views_tile needs <recipe> <0..3>");
        }
        const tileSize = intFlag(parsed.flags["tile-size"], "tile-size", 64, 4096) ?? 1024;
        const opts: BuildOptions = {};
        if (typeof parsed.flags.out === "string") opts.outDir = parsed.flags.out;
        if (parsed.flags.fast) opts.fast = true;
        if (parsed.flags["no-ssao"]) opts.noSsao = true;
        const lighting = lightingFlag(parsed.flags.lighting);
        if (lighting !== undefined) opts.lighting = lighting;
        const exposure = exposureFlag(parsed.flags.exposure);
        if (exposure !== undefined) opts.exposure = exposure;
        const ssaa = intFlag(parsed.flags.ssaa, "ssaa", 1, 4);
        if (ssaa !== undefined) opts.ssaa = ssaa;
        await renderViewsTileWorker(recipe, index, tileSize, opts);
        return 0;
      }
      case "help":
        console.log(HELP);
        return 0;
      default:
        throw new UsageError(`unknown command "${parsed.command}"`);
    }
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(`err ${err.message}`);
      console.error("Run `tideforge --help` for usage.");
      return 2;
    }
    console.error(`err ${(err as Error).message}`);
    if (process.env.TIDEFORGE_DEBUG) console.error((err as Error).stack);
    return 1;
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err) => {
    console.error(`err ${(err as Error).message}`);
    process.exitCode = 1;
  });
