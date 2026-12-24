// Agent-native layer: compact skill text, skill installer, and a zero-dependency
// stdio MCP server exposing build/check/inspect/compare/api/lessons as terse tools.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as readline from "node:readline";
import { FORMAT_NAMES, GENERATOR, type FormatName } from "./formats.ts";
import { buildRecipe, checkRecipe, renderCustomViews, type PreviewKind } from "./build.ts";
import { compareSnapshots, inspectFile, loadSnapshot } from "./diagnose.ts";
import { addLesson, evaluateLessons, listLessons, lessonsPrompt } from "./learn.ts";

export const VERSION = "0.1.0";

export const SKILL_MD = `---
name: tideforge
description: Build procedural 3D assets from TypeScript recipes to GLB/OBJ/STL/PLY with previews, diagnostics, and compact agent-friendly output.
---

# Tideforge

Write one self-contained TypeScript recipe, build it with tiny commands, inspect files without guessing.

## Commands (run in any project; binary is \`tideforge\`, source is \`node src/cli.ts\`)

- \`tideforge build recipe.ts\` → writes \`out/<name>/\` (GLB + manifest.json). One line: \`ok name Nt Nv KB → path\`
- \`tideforge build recipe.ts --preview\` → \`views.png\`: one 2K (2048²) 2×2 image of four 1K angle renders (default preview); \`--fast\` halves it
- \`tideforge build recipe.ts --format all --preview all --report --ascii\` → all formats, views/hero/sheet/diagnostics PNGs, report.json, ASCII
- \`tideforge view recipe.ts --azimuth 120 --elevation 30 --size 1024\` → one arbitrary-angle PNG (\`--azimuth\` takes a comma list); \`--camera NAME\` uses a recipe \`views\` preset; \`--mode beauty|wireframe|normals|albedo|uv|clay\`
- \`tideforge build recipe.ts --against prevDir\` → regression diff (exit 1 on new errors/regressions)
- \`tideforge inspect file.glb [--json] [--ascii]\` → stats, bounds, gremlins with fixes (works on glb/gltf/obj/stl/ply)
- \`tideforge compare beforeDir afterDir [--json]\`
- \`tideforge check recipe.ts\` → compile + validate, writes nothing
- \`tideforge mcp\` → stdio MCP server (tools: tideforge_build, tideforge_view, tideforge_check, tideforge_inspect, tideforge_compare, tideforge_api, tideforge_lessons)
- \`tideforge skill [--install]\` → print or install this skill for Claude Code / Codex / OpenCode
- \`tideforge learn add "<rule>"\` → candidate lesson; \`learn eval\`; user runs \`learn approve <id>\`; \`learn prompt\` prints active rules

Flags: \`--out DIR\`, \`--format glb,gltf,obj,stl,ply|all\`, \`--preview views,hero,sheet,diag|all\`, \`--views-size N\`, \`--ascii\`, \`--report\`, \`--json\`, \`--fast\`, \`--ssaa 1-4\`, \`--hero-size N\`, \`--sheet-tile WxH\`, \`--no-ssao\`, \`-q\`. View flags: \`--azimuth LIST\`, \`--elevation N\`, \`--fov N\`, \`--size N\`, \`--camera NAME\`, \`--mode MODE\`, \`--no-ground\`.
Exit codes: 0 ok · 1 asset/check/regression failure · 2 usage/IO error.
Gremlin codes are stable: TF001 non-finite, TF003 bad container, TF010 normals, TF011 degenerate, TF012 index range, TF013 winding, TF020-023 budgets, TF030-032 scale, TF040-045 materials/UVs.

## Recipe shape

\`\`\`ts
import { defineAsset, group, part, box, cylinder, sphere, lathe, loft, tube, torus, cone, extrude, mergeGeometries, flatFaces, transformGeometry, quatFromEulerXYZ, TAU, type Geometry } from "tideforge";

export default defineAsset({
  name: "my_asset",                    // [a-zA-Z0-9_-]
  title: "My Asset",
  units: "meters",
  background: "#101820",
  palette: {
    oak: { color: "#7a5230", roughness: 0.8, texture: "wood" },       // texture: wood|metal|fabric|stone|checker
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 120 },
  views: {                                   // optional camera presets -> glTF cameras + view --camera
    hero: { eye: [1.6, 1.1, 2.2], target: [0, 0.7, 0], fov: 35 },
  },
  build: () => [
    group("root", [
      part("base", box({ size: [2, 0.3, 1.2] }), "oak", { pos: [0, 0.15, 0] }),
      part("post", cylinder({ radius: 0.12, height: 1.6, segments: 16 }), "steel", { pos: [0, 1.1, 0] }),
    ]),
  ],
});
\`\`\`

Geometry helpers return \`{ positions: Float32Array, normals: Float32Array, indices: Uint32Array }\` (Y up, meters).
Box: \`box({ size:[x,y,z], bevel? })\` · Cylinder: \`cylinder({ radius | radiusTop/radiusBottom, height, segments?, cap?, flat? })\` · Sphere: \`sphere({ radius, widthSegments?, heightSegments? })\` · Cone: \`cone({ radius, height, segments? })\` · Torus: \`torus({ radius, tube, radialSegments?, tubularSegments?, arc? })\` · Lathe: \`lathe({ profile:[[r,y],...], segments?, cap?, flat? })\` · Loft: \`loft({ sections:[{ z, points:[[x,y],...] }], cap?, smooth? })\` · Tube: \`tube({ points:[[x,y,z],...], radius, radialSegments?, closed?, caps? })\` · Extrude: \`extrude({ points:[[x,y],...], depth })\` (XY polygon extruded along Z, centred on z=0).
Transforms: \`part(name, geometry, material, { pos, rot, scale, quat })\`; inline material \`{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }\` also works.
Every recipe is self-contained: only \`import ... from "tideforge"\`; no other imports (works in the single binary).

## Workflow that saves tokens

1. Run \`tideforge build recipe.ts --ascii\` (or \`--json\`) → read the one-line stats + gremlins.
2. Fix gremlins by code and \`fix:\` hint before rendering images.
3. Ask for eyes: \`--preview\` gives \`views.png\` (four 1K angles in one 2K 2×2 grid); \`--preview all\` adds hero.png, sheet.png, diagnostics.png; \`view --azimuth N\` / \`view --camera NAME\` for a close-up or interior.
4. Before changing an approved asset, build to a new \`--out\` and use \`--against\` to catch regressions.
5. Never dump manifest.json or report.json wholesale; use \`inspect --json\` or read specific fields.
`;

export function skillInstallTargets(home = os.homedir()): Array<{ agent: string; file: string }> {
  return [
    { agent: "claude", file: path.join(home, ".claude", "skills", "tideforge", "SKILL.md") },
    { agent: "codex", file: path.join(home, ".codex", "skills", "tideforge", "SKILL.md") },
    { agent: "opencode", file: path.join(home, ".config", "opencode", "skills", "tideforge", "SKILL.md") },
  ];
}

export function installSkill(
  targets: Array<{ agent: string; file: string }> = skillInstallTargets(),
  content = SKILL_MD,
): string[] {
  const written: string[] = [];
  for (const t of targets) {
    fs.mkdirSync(path.dirname(t.file), { recursive: true });
    fs.writeFileSync(t.file, content);
    written.push(t.file);
  }
  return written;
}

// ---------------------------------------------------------------------------
// MCP server (JSON-RPC 2.0 over newline-delimited stdio)
// ---------------------------------------------------------------------------

const API_REF = `Tideforge recipe API (import from "tideforge"):
defineAsset({name,title?,description?,units?,background?,palette,budget?,views?,build})
views: {name: {eye:[x,y,z], target:[x,y,z], fov?}} // camera presets -> glTF cameras + "tideforge view --camera NAME"
group(name, children, transform?) · part(name, geometry, materialKey|MaterialSpec, transform?)
at(node, transform) · place(node, transform)
box({size:[x,y,z],bevel?}) · cylinder({radius|radiusTop/radiusBottom,height,segments?,cap?}) · cone({radius,height,segments?})
sphere({radius,widthSegments?,heightSegments?}) · torus({radius,tube,radialSegments?,tubularSegments?,arc?}) · lathe({profile:[[r,y]],segments?,cap?})
loft({sections:[{z,points:[[x,y]]}],cap?,smooth?}) · tube({points:[[x,y,z]],radius,radialSegments?,closed?,caps?})
extrude({points:[[x,y]],depth}) // XY outline extruded along Z, centred
transformGeometry(g,{pos?,rot?,scale?,quat?}) · mergeGeometries(gs) · flatFaces(g) · flatGeometry(g) · smoothNormals(pos,idx)
MaterialSpec: {color,roughness?,metallic?,alpha?,emissive?,emissiveStrength?,doubleSided?,texture?:"wood"|"metal"|"fabric"|"stone"|"checker"}
Budget: {triangles?,bytes?,parts?,maxDimension?} (defaults 12000 tris / 400000 glb bytes / 120 parts)
Transform: {pos?:[x,y,z],rot?:[x,y,z] radians,scale?:number|[x,y,z],quat?:[x,y,z,w]}
Full skill: run "tideforge skill".`;

const TOOLS = [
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
  if (name === "tideforge_build") {
    const res = await buildRecipe(String(args.recipe), {
      ...(typeof args.out === "string" ? { outDir: args.out } : {}),
      formats: parseFormats(args.formats),
      preview: parsePreviews(args.preview),
      ...(args.viewsSize !== undefined && args.viewsSize !== null ? { viewsSize: Number(args.viewsSize) } : {}),
      ascii: args.ascii === true,
      report: args.report === true,
      fast: args.fast === true,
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
    const res = await renderCustomViews(String(args.recipe), {
      ...(typeof args.out === "string" ? { outDir: args.out } : {}),
      ...(num(args.size) !== undefined ? { size: num(args.size) } : {}),
      ...(azimuths ? { azimuths } : {}),
      ...(num(args.elevation) !== undefined ? { elevation: num(args.elevation) } : {}),
      ...(num(args.fov) !== undefined ? { fov: num(args.fov) } : {}),
      ...(typeof args.camera === "string" ? { camera: args.camera } : {}),
      ...(modeRaw ? { mode: modeRaw as any } : {}),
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
          instructions: "Tideforge builds procedural 3D assets from TS recipes. Start with tideforge_api or the tideforge skill; build default is terse.",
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
