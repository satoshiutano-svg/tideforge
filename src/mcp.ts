// Agent-native layer: embedded skill texts, skill catalog/installer, and a zero-dependency
// stdio MCP server exposing skill/build/view/check/inspect/compare/api/lessons as terse tools.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as readline from "node:readline";
import { FORMAT_NAMES, GENERATOR, type FormatName } from "./formats.ts";
import { buildRecipe, checkRecipe, renderCustomViews, type PreviewKind } from "./build.ts";
import { compareSnapshots, inspectFile, loadSnapshot } from "./diagnose.ts";
import { addLesson, evaluateLessons, listLessons, lessonsPrompt } from "./learn.ts";
import { LIGHTING_PRESETS } from "./render.ts";
import { SKILLS, SKILL_NAMES, type SkillDef } from "./skills-data.ts";
import { TEMPLATE_NAMES, getTemplate, renderTemplate } from "./templates.ts";

export const VERSION = "0.4.0";

export {
  SKILLS,
  SKILL_NAMES,
};
export type { SkillDef };

export const SKILL_MD = SKILLS.tideforge.content;

export interface SkillSummary {
  name: string;
  description: string;
  lines: number;
}

/** Compact list of the agent skills (name, one-line description, line count). */
export function skillCatalog(): SkillSummary[] {
  return SKILL_NAMES.map((name) => {
    const s = SKILLS[name];
    return { name: s.name, description: s.description, lines: s.content.replace(/\n$/, "").split("\n").length };
  });
}

export function getSkill(name: string): SkillDef | undefined {
  return SKILLS[name];
}

export interface SkillInstallTarget {
  agent: string;
  dir: string;
}

export function skillInstallTargets(home = os.homedir()): SkillInstallTarget[] {
  return [
    { agent: "claude", dir: path.join(home, ".claude", "skills") },
    { agent: "codex", dir: path.join(home, ".codex", "skills") },
    { agent: "opencode", dir: path.join(home, ".config", "opencode", "skills") },
  ];
}

/** Install skills (all by default) into each agent's skills directory; returns written paths. */
export function installSkills(
  targets: SkillInstallTarget[] = skillInstallTargets(),
  names: readonly string[] = SKILL_NAMES,
): string[] {
  for (const n of names) {
    if (!SKILLS[n]) throw new Error(`Unknown skill "${n}" (allowed: ${SKILL_NAMES.join(", ")})`);
  }
  const written: string[] = [];
  for (const t of targets) {
    for (const n of names) {
      const file = path.join(t.dir, n, "SKILL.md");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, SKILLS[n].content);
      written.push(file);
    }
  }
  return written;
}

// ---------------------------------------------------------------------------
// MCP server (JSON-RPC 2.0 over newline-delimited stdio)
// ---------------------------------------------------------------------------

const API_REF = `Tideforge recipe API (import from "tideforge"):
defineAsset({name,title?,description?,units?,background?,palette,budget?,views?,rig?,build})
rig: {bones:[{name,parent?,pos?,rot?}], pose?} // auto skin weights (<=4, normalized), glTF skins JOINTS_0/WEIGHTS_0, skinned preview
group(name, children, transform?) · part(name, geometry, materialKey|MaterialSpec, transform?, opts?:{skin?:boolean|string[]}) · anchor(name, transform?) // empty socket node
at(node, transform) · place(node, transform)
views: {name: {eye:[x,y,z], target:[x,y,z], fov?}} // camera presets -> glTF cameras + "tideforge view --camera NAME"
group(name, children, transform?) · part(name, geometry, materialKey|MaterialSpec, transform?)
at(node, transform) · place(node, transform)
box({size:[x,y,z],bevel?}) · cylinder({radius|radiusTop/radiusBottom,height,segments?,cap?}) · cone({radius,height,segments?})
sphere({radius,widthSegments?,heightSegments?}) · torus({radius,tube,radialSegments?,tubularSegments?,arc?}) · lathe({profile:[[r,y]],segments?,cap?})
loft({sections:[{z,points:[[x,y]]}],cap?,smooth?}) · tube({points:[[x,y,z]],radius,radialSegments?,closed?,caps?})
extrude({points:[[x,y]],depth}) // XY outline extruded along Z, centred
transformGeometry(g,{pos?,rot?,scale?,quat?}) · mergeGeometries(gs) · flatFaces(g) · flatGeometry(g) · smoothNormals(pos,idx)
UVs/tangents: all primitives author UVs (1 unit=1m) · ensureGeometryUv(g) · uvBox/uvPlanar/uvCylindrical/uvSpherical(g,opts) · uvTransform(g,{scale?,offset?,rotation?}) · computeTangents(g) (glTF VEC4)
Shape ops: mirrorGeometry(g,axis,{merge?}) · arrayGeometry(g,{count,offset?,rotation?,scale?}) · solidifyGeometry(g,thickness) · weldGeometry(g,tol?) · subdivideGeometry(g,levels?,{smooth?}) · decimateGeometry(g,{ratio?|targetTriangles?}) · booleanGeometry(a,b,"union"|"difference"|"intersect") · bend/twist/taper/shearGeometry(g,{axis?,...}) · sweepCurve(points,{radius?|width?,radialSegments?,thickness?,taper?,closed?,caps?})
MaterialSpec: {color,roughness?,metallic?,alpha?,emissive?,emissiveStrength?,doubleSided?,texture?:"wood"|"metal"|"fabric"|"stone"|"brick"|"concrete"|"rust"|"leather"|"paint"|"checker",maps?:{albedo?,normal?,orm?,normalScale?},mapSize?:256|512|1024|2048} // texture legacy or PBR maps (auto UVs/tangents)
Budget: {triangles?,bytes?,parts?,maxDimension?,textureBytes?,textureCount?} (code defaults 40000 tris / 2000000 glb bytes / 400 parts; set explicit budgets)
Transform: {pos?:[x,y,z],rot?:[x,y,z] radians,scale?:number|[x,y,z],quat?:[x,y,z,w]}
Recipe: scaffold with "./tideforge new <template> <name> --quick" (templates: ${TEMPLATE_NAMES.join(", ")}) or write recipes/<name>.ts from the starter recipe in "tideforge skill tideforge" · fast loop: "tideforge quick recipe.ts"
Skills (8): tideforge, tideforge-reference, tideforge-recipe, tideforge-materials, tideforge-look, tideforge-debug, tideforge-workflow, tideforge-mcp — the front door "tideforge" alone covers the fast path; MCP tideforge_skill {name} or CLI "tideforge skill <name>".`;

const TOOLS = [
  {
    name: "tideforge_new",
    description: "Scaffold a realistic, textured starter recipe from a template: lantern, bench, crate or house. Writes recipes/<name>.ts.",
    inputSchema: {
      type: "object",
      properties: {
        template: { type: "string", description: `Template: ${TEMPLATE_NAMES.join(" | ")}` },
        name: { type: "string", description: "Asset name (lowercase snake_case, e.g. storm_lantern)" },
        out: { type: "string", description: "Recipe directory (default recipes)" },
      },
      required: ["template", "name"],
    },
  },
  {
    name: "tideforge_build",
    description: "Build a Tideforge TS recipe to out/<name>/ (GLB default). Returns compact stats, files, gremlins.",
    inputSchema: {
      type: "object",
      properties: {
        recipe: { type: "string", description: "Path to recipe .ts" },
        out: { type: "string", description: "Output directory" },
        formats: { type: "string", description: "Comma list: glb,gltf,obj,stl,ply or all (default glb)" },
        preview: { type: "string", description: "Comma list: views,hero,sheet,diag or all (default none; views = 4-angle 2K grid)" },
        viewsSize: { type: "number", description: "Overall views.png edge in px (default 2048, fast 1024)" },
        ascii: { type: "boolean" },
        report: { type: "boolean" },
        fast: { type: "boolean" },
        lighting: { type: "string", description: "Beauty lighting preset: studio|sun|overcast|dramatic" },
        exposure: { type: "number", description: "Exposure multiplier 0.05-8 (default 1)" },
        against: { type: "string", description: "Previous build dir or manifest.json" },
      },
      required: ["recipe"],
    },
  },
  {
    name: "tideforge_view",
    description: "Render any angle of a recipe to PNG(s): azimuth/elevation/fov/size, or a recipe camera preset name.",
    inputSchema: {
      type: "object",
      properties: {
        recipe: { type: "string", description: "Path to recipe .ts" },
        azimuth: { type: "string", description: "Azimuth in degrees, or comma list e.g. -35,55,145,235 (default -35)" },
        elevation: { type: "number", description: "Elevation in degrees (default 19)" },
        fov: { type: "number", description: "Vertical FOV degrees (default 30; camera presets use their own)" },
        size: { type: "number", description: "Square output edge px (default 1024)" },
        camera: { type: "string", description: "Recipe camera preset name" },
        mode: { type: "string", description: "beauty|wireframe|normals|albedo|uv|clay" },
        lighting: { type: "string", description: "Beauty lighting preset: studio|sun|overcast|dramatic" },
        exposure: { type: "number", description: "Exposure multiplier 0.05-8 (default 1)" },
        out: { type: "string", description: "Output directory" },
        fast: { type: "boolean" },
      },
      required: ["recipe"],
    },
  },
  {
    name: "tideforge_check",
    description: "Compile + validate a recipe without writing files.",
    inputSchema: { type: "object", properties: { recipe: { type: "string" } }, required: ["recipe"] },
  },
  {
    name: "tideforge_inspect",
    description: "Diagnose .glb/.gltf/.obj/.stl/.ply: stats, bounds, gremlins with fixes.",
    inputSchema: {
      type: "object",
      properties: { file: { type: "string" }, ascii: { type: "boolean" } },
      required: ["file"],
    },
  },
  {
    name: "tideforge_compare",
    description: "Diff two builds (directories or manifest.json) and flag regressions.",
    inputSchema: {
      type: "object",
      properties: { before: { type: "string" }, after: { type: "string" } },
      required: ["before", "after"],
    },
  },
  {
    name: "tideforge_api",
    description: "Compact Tideforge recipe API reference.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "tideforge_skill",
    description: "List Tideforge's 8 focused skills or fetch one skill by name (start with \"tideforge\"); compact markdown designed to stop agents guessing.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Skill name: tideforge | tideforge-reference | tideforge-recipe | tideforge-materials | tideforge-look | tideforge-debug | tideforge-workflow | tideforge-mcp (omit to list)" },
      },
    },
  },
  {
    name: "tideforge_lessons",
    description: "Gated lessons: list active/candidates, add a candidate rule, or evaluate candidates. Approval is user-only via CLI.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "eval"] },
        rule: { type: "string", description: "Rule text for action=add" },
      },
      required: ["action"],
    },
  },
];

const PREVIEW_MAP: Record<string, PreviewKind[]> = {
  views: ["views"],
  hero: ["hero"],
  sheet: ["sheet"],
  diag: ["diag"],
  diagnostics: ["diag"],
  all: ["views", "hero", "sheet", "diag"],
};

function parseFormats(v: unknown): FormatName[] {
  if (v === undefined || v === null || v === "") return ["glb"];
  const parts = (Array.isArray(v) ? v.join(",") : String(v)).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (parts.includes("all")) return [...FORMAT_NAMES];
  for (const p of parts) if (!FORMAT_NAMES.includes(p as FormatName)) throw new Error(`unknown format "${p}"`);
  return parts as FormatName[];
}

function parsePreviews(v: unknown): PreviewKind[] {
  if (v === undefined || v === null || v === "") return [];
  const parts = (Array.isArray(v) ? v.join(",") : String(v)).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out: PreviewKind[] = [];
  for (const p of parts) {
    const mapped = PREVIEW_MAP[p];
    if (!mapped) throw new Error(`unknown preview "${p}"`);
    for (const x of mapped) if (!out.includes(x)) out.push(x);
  }
  return out;
}

function compactGremlins(gremlins: Array<{ code: string; severity: string; detail: string; fix: string; count: number }>) {
  return gremlins.map((g) => ({ code: g.code, severity: g.severity, count: g.count, detail: g.detail, fix: g.fix }));
}

async function callTool(name: string, args: Record<string, any>): Promise<{ text: string; isError?: boolean }> {
  if (name === "tideforge_new") {
    const template = String(args.template ?? "");
    const assetName = String(args.name ?? "");
    if (!getTemplate(template)) throw new Error(`unknown template "${template}" (allowed: ${TEMPLATE_NAMES.join(", ")})`);
    const source = renderTemplate(template, assetName);
    const dir = typeof args.out === "string" && args.out ? args.out : "recipes";
    const file = path.join(dir, `${assetName}.ts`);
    if (fs.existsSync(file)) throw new Error(`recipe already exists: ${file} (edit it or choose another name)`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, source);
    return {
      text: JSON.stringify({
        ok: true,
        template,
        name: assetName,
        file,
        next: `tideforge_build {recipe:"${file}", preview:"views", fast:true}`,
      }),
    };
  }
  if (name === "tideforge_build") {
    const lightingRaw = args.lighting === undefined || args.lighting === null || args.lighting === "" ? undefined : String(args.lighting).toLowerCase();
    if (lightingRaw !== undefined && !(LIGHTING_PRESETS as string[]).includes(lightingRaw)) {
      throw new Error(`unknown lighting preset "${lightingRaw}" (allowed: ${LIGHTING_PRESETS.join(", ")})`);
    }
    const exposureRaw = args.exposure === undefined || args.exposure === null || args.exposure === "" ? undefined : Number(args.exposure);
    if (exposureRaw !== undefined && (!Number.isFinite(exposureRaw) || exposureRaw <= 0)) throw new Error(`exposure must be a positive number, got ${String(args.exposure)}`);
    const res = await buildRecipe(String(args.recipe), {
      ...(typeof args.out === "string" ? { outDir: args.out } : {}),
      formats: parseFormats(args.formats),
      preview: parsePreviews(args.preview),
      ...(args.viewsSize !== undefined && args.viewsSize !== null ? { viewsSize: Number(args.viewsSize) } : {}),
      ascii: args.ascii === true,
      report: args.report === true,
      fast: args.fast === true,
      ...(lightingRaw !== undefined ? { lighting: lightingRaw as any } : {}),
      ...(exposureRaw !== undefined ? { exposure: exposureRaw } : {}),
      ...(typeof args.against === "string" ? { against: args.against } : {}),
    });
    const m = res.manifest;
    const fileList = Object.entries(m.files).filter(([, p]) => p).map(([k, p]) => `${k}:${p}`);
    const payload: Record<string, unknown> = {
      ok: res.ok,
      name: m.name,
      out: res.outDir,
      bytes: m.bytes,
      sha256: m.sha256,
      stats: { tris: m.stats.triangles, verts: m.stats.vertices, parts: m.stats.parts, materials: m.stats.materials, nodes: m.stats.nodes },
      bounds: m.bounds.size,
      files: fileList,
      gremlins: compactGremlins(res.gremlins),
      timingsMs: res.timingsMs,
    };
    if (m.rig) payload.rig = m.rig;
    if (m.anchors) payload.anchors = m.anchors;
    if (res.comparison) payload.comparison = res.comparison;
    if (res.ascii !== undefined) payload.ascii = res.ascii;
    return { text: JSON.stringify(payload), isError: !res.ok };
  }
  if (name === "tideforge_view") {
    const azimuthRaw = args.azimuth;
    let azimuths: number[] | undefined;
    if (azimuthRaw !== undefined && azimuthRaw !== null && azimuthRaw !== "") {
      const parts = Array.isArray(azimuthRaw) ? azimuthRaw : String(azimuthRaw).split(",");
      azimuths = parts.map((p) => Number(String(p).trim()));
      if (azimuths.some((n) => !Number.isFinite(n))) throw new Error(`azimuth must be degree number(s), got ${JSON.stringify(azimuthRaw)}`);
    }
    const num = (v: unknown): number | undefined => (v === undefined || v === null || v === "" ? undefined : Number(v));
    const modeRaw = args.mode === undefined ? undefined : String(args.mode).toLowerCase();
    const lightingRaw = args.lighting === undefined || args.lighting === null || args.lighting === "" ? undefined : String(args.lighting).toLowerCase();
    if (lightingRaw !== undefined && !(LIGHTING_PRESETS as string[]).includes(lightingRaw)) {
      throw new Error(`unknown lighting preset "${lightingRaw}" (allowed: ${LIGHTING_PRESETS.join(", ")})`);
    }
    const exposureRaw = num(args.exposure);
    const res = await renderCustomViews(String(args.recipe), {
      ...(typeof args.out === "string" ? { outDir: args.out } : {}),
      ...(num(args.size) !== undefined ? { size: num(args.size) } : {}),
      ...(azimuths ? { azimuths } : {}),
      ...(num(args.elevation) !== undefined ? { elevation: num(args.elevation) } : {}),
      ...(num(args.fov) !== undefined ? { fov: num(args.fov) } : {}),
      ...(typeof args.camera === "string" ? { camera: args.camera } : {}),
      ...(modeRaw ? { mode: modeRaw as any } : {}),
      ...(lightingRaw !== undefined ? { lighting: lightingRaw as any } : {}),
      ...(exposureRaw !== undefined ? { exposure: exposureRaw } : {}),
      fast: args.fast === true,
    });
    return { text: JSON.stringify({ ok: res.ok, name: res.name, out: res.outDir, width: res.width, height: res.height, files: res.files, ms: res.ms }) };
  }
  if (name === "tideforge_check") {
    const res = await checkRecipe(String(args.recipe));
    const ok = res.checksOk && res.summary.errors === 0;
    return {
      text: JSON.stringify({
        ok,
        name: res.manifestName,
        tris: res.stats.triangles,
        verts: res.stats.vertices,
        bytes: res.glbBytes,
        checks: res.checks,
        gremlins: compactGremlins(res.gremlins),
      }),
      isError: !ok,
    };
  }
  if (name === "tideforge_inspect") {
    const res = inspectFile(String(args.file), { ascii: args.ascii === true });
    return {
      text: JSON.stringify({
        ok: res.ok,
        file: res.file,
        format: res.format,
        bytes: res.bytes,
        name: res.name,
        stats: res.stats,
        bounds: res.bounds ? { size: res.bounds.size, min: res.bounds.min, max: res.bounds.max } : null,
        sha256: res.sha256,
        gremlins: compactGremlins(res.gremlins),
        topParts: res.topParts,
        ...(res.rig !== undefined ? { rig: res.rig } : {}),
        ...(res.ascii !== undefined ? { ascii: res.ascii } : {}),
      }),
      isError: !res.ok,
    };
  }
  if (name === "tideforge_compare") {
    const a = loadSnapshot(String(args.before));
    const b = loadSnapshot(String(args.after));
    const cmp = compareSnapshots(a.snapshot, b.snapshot, String(args.before));
    return { text: JSON.stringify(cmp), isError: !cmp.ok };
  }
  if (name === "tideforge_api") return { text: API_REF };
  if (name === "tideforge_skill") {
    const skillName = typeof args.name === "string" ? args.name.trim() : "";
    if (!skillName) return { text: JSON.stringify(skillCatalog()) };
    const skill = SKILLS[skillName];
    if (!skill) {
      return { text: `error: unknown skill "${skillName}" (allowed: ${SKILL_NAMES.join(", ")})`, isError: true };
    }
    return { text: skill.content };
  }
  if (name === "tideforge_lessons") {
    const action = String(args.action ?? "list");
    if (action === "list") {
      const l = listLessons();
      return { text: JSON.stringify({ version: l.version, active: l.active, candidates: l.candidates, prompt: lessonsPrompt() }) };
    }
    if (action === "add") {
      const lesson = addLesson(String(args.rule ?? ""));
      return { text: JSON.stringify({ added: lesson, next: "Run action=eval; approval is user-only: tideforge learn approve " + lesson.id }) };
    }
    if (action === "eval") {
      const summary = await evaluateLessons();
      return { text: JSON.stringify(summary), isError: !summary.passed };
    }
    throw new Error(`unknown lessons action "${action}"`);
  }
  throw new Error(`unknown tool "${name}"`);
}

function send(msg: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

async function handleMessage(msg: any): Promise<void> {
  const id = msg?.id;
  const method = msg?.method;
  const isNotification = id === undefined || id === null;
  try {
    if (method === "initialize") {
      const requested = msg.params?.protocolVersion;
      const protocolVersion = typeof requested === "string" ? requested : "2024-11-05";
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "tideforge", version: VERSION },
          instructions: "Tideforge builds procedural 3D assets from TS recipes. Start with tideforge_skill {name:\"tideforge\"} (one skill covers the fast path), scaffold with tideforge_new or write a recipe, then loop tideforge_build with preview:\"views\", fast:true; default output is terse.",
        },
      });
      return;
    }
    if (isNotification) return; // notifications/initialized, notifications/cancelled, ...
    if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }
    if (method === "tools/call") {
      const toolName = msg.params?.name;
      const args = msg.params?.arguments ?? {};
      const def = TOOLS.find((t) => t.name === toolName);
      if (!def) {
        send({ jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${toolName}` } });
        return;
      }
      try {
        const out = await callTool(toolName, args);
        send({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: out.text }], ...(out.isError ? { isError: true } : {}) },
        });
      } catch (err) {
        send({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: `error: ${(err as Error).message}` }], isError: true },
        });
      }
      return;
    }
    if (method === "resources/list") {
      send({ jsonrpc: "2.0", id, result: { resources: [] } });
      return;
    }
    if (method === "prompts/list") {
      send({ jsonrpc: "2.0", id, result: { prompts: [] } });
      return;
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (err) {
    if (!isNotification) {
      send({ jsonrpc: "2.0", id, error: { code: -32603, message: (err as Error).message } });
    }
  }
}

export async function runMcpServer(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let chain: Promise<void> = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    chain = chain.then(async () => {
      let msg: any;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return;
      }
      if (Array.isArray(msg)) {
        for (const m of msg) await handleMessage(m);
      } else {
        await handleMessage(msg);
      }
    });
  });
  await new Promise<void>((resolve) => rl.on("close", () => resolve()));
  await chain;
}

export { GENERATOR };
