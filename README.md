# Tideforge

**Code in, 3D asset out.** A lightweight, zero-dependency TypeScript procedural 3D asset builder for agents and humans. Write one self-contained TS recipe, get a game-ready **GLB** (plus glTF, OBJ, STL, PLY on demand), software-rendered previews, gremlin diagnostics with fixes, and regression checks — no browser, no GPU, no Python, no `npm install`.

```
recipe.ts  ->  asset.glb + manifest.json            (default, ~0.2s, one-line output)
           ->  + gltf/obj/stl/ply + hero.png + sheet.png + diagnostics.png
               + report.json + ASCII + compare diff (opt-in)
```

## Highlights

- **Zero runtime dependencies.** Runs on Node.js >= 22.18 (native TypeScript type stripping) or as a **single 104 MB executable** with no Node needed.
- **Fast, deterministic, seed-free.** Same recipe, same bytes in the same runtime; the sloop proof asset (72 parts, 6,354 tris) builds in ~0.2s.
- **Five formats, one parser.** Export GLB, glTF (+.bin), OBJ (+.mtl), binary STL, binary/ASCII PLY. `inspect` reads all five back into a common scene for stats, bounds, and gremlin checks.
- **Software previews that look good.** Z-buffered rasterizer with ACES tone mapping, supersampling, screen-space ambient occlusion, soft studio shadows, Fresnel/environment reflections for metals, procedural wood/metal/fabric/stone/checker textures, a 6-view turnaround sheet, and a 2×2 diagnostic sheet (wireframe / normals / albedo / UV checker). Plus compact ASCII for terminals.
- **Gremlins, not generic errors.** Stable codes (`TF001`–`TF045`) for non-finite values, bad normals, winding mismatches, degenerate triangles, budget overflow, tiny/huge/flat scales, missing UVs, alpha-material caveats, etc. — each with a `fix:` hint.
- **General purpose.** Ships are one proof; `examples/` includes a garden bench and a storm lantern. Furniture, props, architecture, vehicles, kit-bash parts — if you can describe it procedurally, build it.
- **Agent-native.** Terse default CLI output, compact `--json`, a stdio **MCP server**, a short installable **skill** for Claude Code / Codex / OpenCode, and a **gated lessons loop** (add candidate → eval → user approves → versioned, reversible).
- **Self-contained recipes.** Recipes only `import ... from "tideforge"` and work identically from source or inside the single binary.
- **For coding agents:** `AGENTS.md` has the rules, `skills/tideforge/SKILL.md` is a 61-line skill, and `TEST_PROMPTS.md` has six copy-paste test prompts.

## Quick start

Source (Node 26 in this workspace; Node 22.18+ needs no flags on 24+):

```bash
node src/cli.ts check recipes/sloop_hull.ts
node src/cli.ts build recipes/sloop_hull.ts
# ok sloop_hull 6354t 6042v 308.2KB 0.16s → out/sloop_hull/sloop_hull.glb

node src/cli.ts build examples/lantern.ts --preview all --report --ascii
node src/cli.ts inspect out/lantern/lantern.glb
```

Single binary (no Node at runtime):

```bash
node scripts/build-binary.mjs          # → dist/tideforge (Bun compile; needs bun once)
./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report
env -i PATH=/usr/bin:/bin HOME=/tmp ./dist/tideforge inspect out/sloop_hull/sloop_hull.glb
```

## CLI

```
tideforge build <recipe.ts...> [options]     Build asset(s). Default writes GLB + manifest.json only.
tideforge check <recipe.ts...> [--json]      Compile + validate, write nothing
tideforge inspect <file...> [--json] [--ascii]  Diagnose .glb .gltf .obj .stl .ply
tideforge compare <before> <after> [--json]  Diff two builds (dir or manifest.json); exit 1 on regression
tideforge mcp                                Start stdio MCP server
tideforge skill [--install]                  Print or install the compact agent skill
tideforge learn <list|add|eval|approve|reject|revert|prompt> [args]
tideforge --help | --version
```

Build options:

| Option | Meaning |
| --- | --- |
| `--out DIR` | Output dir (default `out/<name>`; with multiple recipes, `DIR/<recipe>`). |
| `--format LIST` | `glb,gltf,obj,stl,ply` or `all` (default `glb`). |
| `--preview LIST` | `hero,sheet,diag` or `all` (default none). |
| `--ascii` | Print a compact ASCII preview. |
| `--report` | Write `report.json` (gremlins, fixes, heaviest parts, formats, timings). |
| `--against PATH` | Compare with a previous build dir or `manifest.json`; exit 1 on new failing checks. |
| `--json` | Print one compact JSON object. |
| `--fast` | Lower preview quality for speed (`ssaa=1`, smaller hero/tiles). |
| `--ssaa N` / `--hero-ssaa N` / `--hero-size N` / `--sheet-tile WxH` | Preview quality/size controls. |
| `--no-ssao` | Disable ambient occlusion in beauty/clay previews. |
| `--home DIR` | Lessons store dir (default `~/.tideforge`, or `TIDEFORGE_HOME`). |
| `-q, --quiet` | Exit code only. |

Exit codes: `0` ok · `1` asset/check/regression failure · `2` usage or IO error. Default stdout is one line: `ok name Nt Nv KB Ns → path`; issues print as compact `err|warn TFxxx … | fix: …` lines. Extra files print on one `out dir: …` line.

## Recipe API

```ts
import {
  defineAsset, group, part, box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude,
  mergeGeometries, flatFaces, transformGeometry, quatFromEulerXYZ, TAU,
  type Geometry,
} from "tideforge";

export default defineAsset({
  name: "crate",                         // [a-zA-Z0-9_-]
  title: "Crate",
  units: "meters",
  background: "#101820",
  palette: {
    oak: { color: "#7a5230", roughness: 0.8, texture: "wood" },
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 120 },
  build: () => [
    group("root", [
      part("base", box({ size: [1, 0.8, 1], bevel: 0.03 }), "oak", { pos: [0, 0.4, 0] }),
      part("band", cylinder({ radius: 0.45, height: 0.08, segments: 16 }), "steel", { pos: [0, 0.55, 0] }),
    ]),
  ],
});
```

- **Geometry**: `box({size,bevel?})`, `cylinder({radius|radiusTop/radiusBottom,height,segments?,cap?,flat?})`, `cone({radius,height})`, `sphere({radius,widthSegments?,heightSegments?})`, `torus({radius,tube,radialSegments?,tubularSegments?,arc?})`, `lathe({profile:[[r,y],...],segments?})`, `loft({sections:[{z,points:[[x,y],...]}],cap?,smooth?})`, `tube({points:[[x,y,z],...],radius,radialSegments?,closed?})`, `extrude({points:[[x,y],...],depth})` (XY outline extruded along Z), plus `mergeGeometries`, `transformGeometry`, `flatFaces`, `flatGeometry`, `smoothNormals`, `triangulatePolygon`.
- **Nodes**: `group(name, children, transform?)`, `part(name, geometry, materialKey | MaterialSpec, transform?)`, `at(node, transform)`, `place(node, transform)`. Transforms accept `{ pos, rot, scale, quat }` (radians, Y-up, meters). Names must be unique across groups/parts.
- **Materials**: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`. Textures: `"wood" | "metal" | "fabric" | "stone" | "checker"` — tileable procedural PNGs embedded in glTF/GLB with auto-generated `TEXCOORD_0` UVs (box-projected, 0.5 tiles/m) and drawn in previews.
- **Budget**: default 12,000 tris / 400,000 GLB bytes / 120 parts; add `maxDimension` to cap size.
- Full compact reference: `tideforge skill`, or MCP tool `tideforge_api`.

## Previews and diagnostics

`--preview hero,sheet,diag` renders:

- `hero.png` — 1024² beauty shot with SSAO, soft shadow, reflections, texture detail.
- `sheet.png` — 6-view turnaround (three-quarter, front, right, back, left, top) with header/stats.
- `diagnostics.png` — 2×2 **wireframe / normals / albedo / UV checker** sheet for quick sanity checks (rendered at 1×; flat modes don't need supersampling).
- `--ascii` — compact shaded ASCII preview (64 columns default, 48 with `--fast`).

Previews are rendered in parallel worker processes when more than one is requested (`--preview all` costs about the slowest single image). Set `TIDEFORGE_SERIAL_PREVIEWS=1` to force serial rendering. Textures are sampled through cached 256² lookup tables, SSAO uses precomputed sample offsets, specular highlights use a 1024-step table instead of per-pixel `Math.pow`, and PNG zlib compression is tuned for speed (level 4, or level 1 with `--fast`).

`inspect` works on every supported format: GLB, glTF (+ external `.bin` or data URI), OBJ (+ `.mtl`), binary/ASCII STL, binary/ASCII PLY. It checks container structure, accessors, node graph, indices, normals, winding, degenerates, bounds and budgets, and reports materials, top parts, sha256 and optional ASCII.

Stable gremlin codes: `TF001` non-finite · `TF002` empty geometry · `TF003` bad container · `TF010` non-unit normal · `TF011` degenerate triangle · `TF012` index out of range · `TF013` winding mismatch (warn) · `TF014` bad accessor · `TF015` bad structure · `TF016` bad node graph · `TF018` bad material · `TF020`–`TF023` budgets (tris/bytes/parts/max-dim) · `TF030` tiny · `TF031` flat · `TF032` huge · `TF040` missing normals · `TF041` no materials (info) · `TF042` unused material (info) · `TF043` alpha material (info) · `TF044` duplicate material name · `TF045` texture without UVs.

## Agent-native workflow

```bash
tideforge skill --install          # writes SKILL.md for Claude Code, Codex, OpenCode user skill dirs
# or copy skills/tideforge/SKILL.md into your project's .agents/skills/tideforge/
```

MCP server (stdio, newline-delimited JSON-RPC 2.0, zero dependencies):

```jsonc
// Claude Code (.mcp.json) / OpenCode (opencode.json: "mcp": {"tideforge": {"type":"local","command":["tideforge","mcp"],"enabled":true}})
{ "mcpServers": { "tideforge": { "command": "tideforge", "args": ["mcp"] } } }
```

```toml
# Codex (~/.codex/config.toml)
[mcp_servers.tideforge]
command = "tideforge"
args = ["mcp"]
```

Tools: `tideforge_build`, `tideforge_check`, `tideforge_inspect`, `tideforge_compare`, `tideforge_api`, `tideforge_lessons`. Results are compact JSON (stats/files/gremlins/ASCII on request) so agents don't burn context on full manifests. Approval of lessons is intentionally **not** exposed over MCP — only a human runs `tideforge learn approve`.

Token-saving loop: `build recipe.ts --ascii` or `--json` → read one-line stats + gremlins with `fix:` hints → fix geometry/budgets before rendering → `--preview all` only when you need eyes → `--against prevDir` before changing an approved asset.

### Gated lessons loop

```bash
tideforge learn add "Prefer tubes <= 8 segments for rigging"
tideforge learn eval                          # deterministic smoke asset + recipes/*.ts
tideforge learn approve L1                    # user-only; fails if eval failed
tideforge learn prompt                        # active rules for agent prompts
tideforge learn revert 0                      # restore an earlier version snapshot
```

Store lives at `~/.tideforge/lessons.json` with snapshots in `~/.tideforge/history/vN.json`; version bumps on every approve/revert, history stays linear and reversible. `tideforge_lessons` MCP tool can list, add candidates, and evaluate, but not promote.

## Single binary

`node scripts/build-binary.mjs` (uses Bun 1.4 `build --compile`, output `dist/tideforge`, ~104 MB) produces one executable that:

- runs all commands (`build/check/inspect/compare/mcp/skill/learn`) with Node/Bun/Python absent from `PATH` and a clean `HOME`;
- loads external TypeScript recipes via `Bun.Transpiler` (Node source uses `module.stripTypeScriptTypes`);
- still reads/writes ordinary files in the current working directory.

Verified with `env -i PATH=/usr/bin:/bin HOME=/tmp/opencode/tf-cleanhome ./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report --ascii`.

## Project layout

```
src/core.ts        math, color, textures, materials, scene DSL, compiler
src/geometry.ts    box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude, flat/merge helpers
src/formats.ts     GLB/glTF(+embedded PNG textures) writers, OBJ/MTL, STL, PLY, format readers
src/diagnose.ts    validation, checks, gremlin catalogue, inspect, report, snapshot compare
src/render.ts      rasterizer, SSAO, preview modes, sheets, ASCII, bitmap font, PNG encoder
src/build.ts       binary-ready recipe loader, build pipeline, manifest/report, check
src/cli.ts         terse CLI
src/mcp.ts         embedded skill text, installer, stdio MCP server
src/learn.ts       gated lesson store, eval suite, versioned approve/revert
src/index.ts       public API surface (recipes import from "tideforge")
scripts/build-binary.mjs   single-executable builder
recipes/sloop_hull.ts      full proof asset (72 parts, 6,354 tris, 12 materials)
examples/lantern.ts        small prop with emissive glass + textures
examples/garden_bench.ts   furniture with merged slats + iron frame
skills/tideforge/SKILL.md  canonical compact agent skill (byte-identical to embedded text)
tests/unit.test.ts         core/geometry/scene/formats/checks/render/recipe tests
tests/pipeline.test.ts     loader, build extras, formats round-trip, compare, gremlins, ASCII/diag
tests/agent.test.ts        learn gating, skill install, MCP protocol, CLI end-to-end
tests/cpp/ + tests/integration/   C++ GltfLoader compatibility harness
```

## Verification

Run with Node 26 (`/home/satoshi35/.local/share/toolchains/node/v26.13.0/bin/node` in this workspace):

```bash
node --test tests/*.test.ts
# tests 49 · pass 49 · fail 0 (~7s)

node src/cli.ts build recipes/sloop_hull.ts --format all --preview all --report
node src/cli.ts inspect out/sloop_hull/sloop_hull.glb
# ok sloop_hull.glb sloop_hull glb 308.2KB 6354t 6042v 72p 85n 12m bounds 6.4×13.7×16.87

bash tests/integration/verify-in-isla-loader.sh
# PASS (C++ GltfLoader reads 6042 vertices, 6354 triangles, 72 primitives, 85 nodes, 12 materials)
```

Measured: default sloop build (GLB+manifest) ~0.15s / 0.21s with binary startup; full all-formats + hero/sheet/diag + report ~3.5s wall (parallel previews, binary or source); `--fast` full previews ~2.1s wall; single hero shot ~1.7s; binary build ~0.6s; binary size 104.3 MB.

## Honest limits

- The renderer is a CPU rasterizer (no PBR image-based lighting, no runtime lights beyond the fixed studio rig, no shadows across transparent parts); previews are for validation and presentation, not offline film rendering.
- Procedural textures are tileable greyscale patterns chosen by name; recipes cannot upload arbitrary image files.
- Single-file recipes only: no relative imports inside recipes (keeps the binary loader simple and deterministic).
- Deterministic bytes are guaranteed within a runtime; Node and Bun zlib can compress embedded PNGs slightly differently, so cross-runtime GLB hashes may differ by a few hundred bytes while geometry/stats match.
- Adaptive tessellation, skeletal animation, skinning, and Draco/KTX2 compression are out of scope.

MIT. See `LAUNCH.md` for the launch kit.
