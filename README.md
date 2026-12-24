# Tideforge

**Code in, 3D asset out.** A lightweight, zero-dependency TypeScript procedural 3D asset builder for agents and humans. Write one self-contained TS recipe, get a game-ready **GLB** (plus glTF, OBJ, STL, PLY on demand), software-rendered previews, gremlin diagnostics with fixes, and regression checks — no browser, no GPU, no Python, no `npm install`.

[![CI](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml/badge.svg)](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >= 22.18](https://img.shields.io/badge/node-%3E%3D22.18-5fa04e.svg)](package.json)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

```
recipe.ts  ->  asset.glb + manifest.json                      (default, ~0.2s, one-line output)
           ->  + views.png                                  (default preview: 2K 4-angle sheet)
           ->  + gltf/obj/stl/ply + hero/sheet/diagnostics  (opt-in)
           ->  + report.json + ASCII + compare diff         (opt-in)
```

<p align="center">
  <img src="docs/media/turntable.gif" width="480" alt="Turntable render of the 72-part sloop hull built from one TypeScript recipe">
</p>
<p align="center">
  <img src="docs/media/views.png" width="600" alt="Default preview: 2048×2048 four-angle views sheet, four 1K renders in a 2×2 grid">
</p>
<p align="center">
  <img src="docs/media/hero.png" width="32%" alt="Hero render, 1024×1024">
  <img src="docs/media/turnaround.png" width="32%" alt="Six-view turnaround sheet">
  <img src="docs/media/diagnostics.png" width="32%" alt="Diagnostic sheet: wireframe, normals, albedo, UV checker">
</p>

<sub>Every image above comes from Tideforge's own CPU renderer: the 72-part sloop hull from `recipes/sloop_hull.ts`. `--preview` (the default preview) writes `views.png` — four 1K angles in one 2K 2×2 sheet; `--preview all` adds the hero, turnaround and diagnostic sheets; the turntable loops `renderHero` over azimuth.</sub>

## Highlights

- **Zero runtime dependencies.** Runs on Node.js >= 22.18 (native TypeScript type stripping) or as a **single ~3 MB executable** (embedded QuickJS + native C host) with no Node needed — Linux x64/arm64 (static), macOS universal, Windows x64.
- **Fast, deterministic, seed-free.** Same recipe, same bytes in the same runtime; the sloop proof asset (72 parts, 6,354 tris) builds in ~0.2s.
- **Five formats, one parser.** Export GLB, glTF (+.bin), OBJ (+.mtl), binary STL, binary/ASCII PLY. `inspect` reads all five back into a common scene for stats, bounds, and gremlin checks.
- **Software previews that look good.** Z-buffered rasterizer with ACES tone mapping, supersampling, screen-space ambient occlusion, soft studio shadows, Fresnel/environment reflections for metals, mipmapped procedural wood/metal/fabric/stone/checker textures, a default **2K four-angle `views.png`** (four 1K orbit renders in a 2×2 grid), arbitrary-angle `tideforge view` renders, a labelled 6-view turnaround sheet with an embedded typeface, and a 2×2 diagnostic sheet (wireframe / normals / albedo / UV checker). Plus compact ASCII for terminals.
- **Gremlins, not generic errors.** Stable codes (`TF001`–`TF045`) for non-finite values, bad normals, winding mismatches, degenerate triangles, budget overflow, tiny/huge/flat scales, missing UVs, alpha-material caveats, etc. — each with a `fix:` hint.
- **General purpose.** Ships are one proof; `examples/` includes a garden bench and a storm lantern. Furniture, props, architecture, vehicles, kit-bash parts — if you can describe it procedurally, build it. Phase A–E plan for cameras, animation, rigging and explorable spaces: [`ROADMAP.md`](ROADMAP.md).
- **Agent-native.** Terse default CLI output, compact `--json`, a stdio **MCP server**, **8 focused installable skills** for Claude Code / Codex / OpenCode, a `tideforge new` template starter, a one-command `tideforge quick` loop, and a **gated lessons loop** (add candidate → eval → user approves → versioned, reversible).
- **Self-contained recipes.** Recipes only `import ... from "tideforge"` and work identically from source or inside the single binary.
- **For coding agents:** `AGENTS.md` has the rules, `skills/` holds the 8 skills (front door `skills/tideforge/SKILL.md`, reference ritual `tideforge-reference`), [`BLUEPRINT.md`](BLUEPRINT.md) maps the system, and `TEST_PROMPTS.md` has copy-paste test prompts.

## Quick start

Source (Node >= 22.18; native TypeScript type stripping):

```bash
node src/cli.ts new crate --template prop              # → recipes/crate.ts (5 templates)
node src/cli.ts quick recipes/crate.ts                 # check + GLB + fast 1K views.png + inspect
node src/cli.ts check recipes/sloop_hull.ts
node src/cli.ts build recipes/sloop_hull.ts
# ok sloop_hull 6354t 6042v 316.8KB 0.16s → out/sloop_hull/sloop_hull.glb

node src/cli.ts build examples/lantern.ts --preview --report --ascii
node src/cli.ts view examples/lantern.ts --azimuth 120 --elevation 30
node src/cli.ts view examples/lantern.ts --camera closeup --size 1024
node src/cli.ts inspect out/lantern/lantern.glb
```

Single binary (no Node at runtime):

```bash
node scripts/build-tiny.mjs            # → dist/tideforge (~3 MB; needs bun once to bundle)
./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report
env -i PATH=/usr/bin:/bin HOME=/tmp ./dist/tideforge inspect out/sloop_hull/sloop_hull.glb
npm run parity                         # 14 Node ↔ tiny parity checks (add --gates for speed/size gates)
```

## CLI

```
tideforge new <name> [--template T] [--out DIR]  Starter recipe (prop|furniture|vehicle|building|character)
tideforge quick <recipe.ts> [options]        Check + GLB + fast 1K views.png + inspect, terse with next: hint
tideforge build <recipe.ts...> [options]     Build asset(s). Default writes GLB + manifest.json only.
tideforge view <recipe.ts> [options]         Render one angle or a recipe camera preset to PNG
tideforge check <recipe.ts...> [--json]      Compile + validate, write nothing
tideforge inspect <file...> [--json] [--ascii]  Diagnose .glb .gltf .obj .stl .ply
tideforge compare <before> <after> [--json]  Diff two builds (dir or manifest.json); exit 1 on regression
tideforge mcp                                Start stdio MCP server
tideforge skill [name] [--install [names...]]    List, print or install the 8 agent skills
tideforge learn <list|add|eval|approve|reject|revert|prompt> [args]
tideforge --help | --version
```

`new` options: `--template prop|furniture|vehicle|building|character` (default `prop`), `--out DIR` (default `recipes/`). The name must match `[a-zA-Z0-9][a-zA-Z0-9_-]*`; an existing file is never overwritten (exit 1); an unknown template exits 2. Output is one line: `ok created recipes/<name>.ts (<template> template) → next: tideforge quick recipes/<name>.ts`.

`quick` options: `--out DIR` (default `out/<name>`), `--against PATH` (regression check), `--json`, `-q`. It compiles, writes the GLB + manifest, renders the fast 1024² four-angle `views.png` and inspects the written GLB, printing three terse lines: `ok <name> Nt Nv KB Np Nm Ns → dir`, `out <glb> + <views.png> (1024px fast)`, `next: …`. On a check/regression failure it prints the gremlin lines plus `next: fix TFxxx …` and exits 1; usage/IO errors exit 2. `--json` returns one compact object (`ok, name, out, files, stats, bounds, gremlins, comparison?, next, ms`).

Build options:

| Option | Meaning |
| --- | --- |
| `--out DIR` | Output dir (default `out/<name>`; with multiple recipes, `DIR/<recipe>`). |
| `--format LIST` | `glb,gltf,obj,stl,ply` or `all` (default `glb`). |
| `--preview LIST` | `views,hero,sheet,diag` or `all` (default none; bare `--preview` = `views`, the 2K four-angle sheet). |
| `--views-size N` | Overall edge of `views.png` in px, 512–4096 (default 2048; `--fast` 1024). |
| `--ascii` | Print a compact ASCII preview. |
| `--report` | Write `report.json` (gremlins, fixes, heaviest parts, formats, timings). |
| `--against PATH` | Compare with a previous build dir or `manifest.json`; exit 1 on new failing checks. |
| `--json` | Print one compact JSON object. |
| `--fast` | Lower preview quality for speed (`ssaa=1`, smaller hero/tiles, 1K views). |
| `--ssaa N` / `--hero-ssaa N` / `--hero-size N` / `--sheet-tile WxH` | Preview quality/size controls. |
| `--no-ssao` | Disable ambient occlusion in beauty/clay previews. |
| `--home DIR` | Lessons store dir (default `~/.tideforge`, or `TIDEFORGE_HOME`). |
| `-q, --quiet` | Exit code only. |

View options (`tideforge view recipe.ts`):

| Option | Meaning |
| --- | --- |
| `--azimuth LIST` | Azimuth in degrees, comma list (default `-35`; e.g. `-35,55,145,235`). |
| `--elevation N` | Elevation in degrees, -89..89 (default 19). |
| `--fov N` | Vertical FOV in degrees (default 30; recipe cameras keep their own). |
| `--size N` | Square output edge 64–4096 (default 1024). |
| `--camera NAME` | Render a recipe `views` preset (eye/target/fov) instead of azimuth/elevation. |
| `--mode MODE` | `beauty`, `wireframe`, `normals`, `albedo`, `uv`, `clay` (default `beauty`). |
| `--no-ground` | Omit the studio floor/shadow in beauty mode. |
| `--fast` | `ssaa=1` + faster PNG encoding. |
| `--out DIR` / `--json` / `-q` | Output dir (default `out/<name>`) / one JSON object / exit code only. |

`view` writes `view_az<az>_el<el>.png` per angle or `view_<camera>.png` for a preset and prints one terse line per file:
`ok lantern view az 120 el 30 1024x1024 1.20s → out/lantern/view_az120_el30.png`.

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
  views: {                               // optional camera presets → glTF cameras + `view --camera`
    hero: { eye: [1.0, 0.8, 1.3], target: [0, 0.4, 0], fov: 30 },
  },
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
- **Views / cameras**: `views: { name: { eye: [x,y,z], target: [x,y,z], fov? } }` — world-space camera presets (eye ≠ target, `fov` 1–179, default 45). Listed in `manifest.views`, exported as glTF `cameras` + scene nodes `view_<name>` (validated by `inspect`), and rendered by `tideforge view --camera <name>` → `view_<name>.png`.
- **Budget**: code default 40,000 tris / 2,000,000 GLB bytes / 400 parts; set an explicit tighter `budget` in every recipe (the 5 templates use 6–12k tris / 250–400 KB) and add `maxDimension` to cap size.
- Full reference: the `tideforge-recipe`, `tideforge-materials` and `tideforge-reference` skills (`tideforge skill <name>`), or MCP tool `tideforge_api`.

## Previews and diagnostics

`--preview` (equivalent to `--preview views`) renders the default preview, **`views.png`**:

- `views.png` — **2K (2048×2048)** 2×2 sheet of four 1K orbit renders (azimuths −35°, 55°, 145°, 235° at 19° elevation) with small corner labels. `--views-size N` sets the overall edge; `--fast` halves it to 1024² (four 512² tiles).
- `--preview all` renders `views.png` plus:
  - `hero.png` — 1024² beauty shot with SSAO, soft shadow, reflections, texture detail.
  - `sheet.png` — 6-view turnaround (three-quarter, front, right, back, left, top) with header/stats.
  - `diagnostics.png` — 2×2 **wireframe / normals / albedo / UV checker** sheet for quick sanity checks (flat modes don't need supersampling).
- `tideforge view recipe.ts --azimuth 120 --elevation 30 --mode wireframe` — one arbitrary-angle PNG (or a comma list of azimuths) without a full build; `--camera NAME` renders a recipe `views` preset; `--mode` also takes `beauty`, `normals`, `albedo`, `uv`, `clay`.
- `--ascii` — compact shaded ASCII preview (64 columns default, 48 with `--fast`).

`tideforge quick` renders this sheet in fast 1K mode (1024²) together with the GLB and inspect in one command. `view` renders any single angle or recipe camera preset without a full build.

Previews render in parallel worker processes: whole-image workers for hero/sheet/diagnostics, and four hidden `__views_tile` workers whose raw RGBA tiles are composed into `views.png` in the parent (`--preview all` costs roughly the slowest image). Set `TIDEFORGE_SERIAL_PREVIEWS=1` to force serial rendering. Textures are sampled through cached procedural mip chains (256 → 32), SSAO uses precomputed sample offsets, specular highlights use a 1024-step table instead of per-pixel `Math.pow`, sheet labels use an embedded Lato bitmap atlas (`src/font-atlas.ts`, OFL — no runtime fonts), and PNG uses unfiltered scanlines with tuned zlib levels (4, or 1 with `--fast`).

`inspect` works on every supported format: GLB, glTF (+ external `.bin` or data URI), OBJ (+ `.mtl`), binary/ASCII STL, binary/ASCII PLY. It checks container structure, accessors, node graph, indices, normals, winding, degenerates, bounds and budgets, and reports materials, top parts, sha256 and optional ASCII.

Stable gremlin codes: `TF001` non-finite · `TF002` empty geometry · `TF003` bad container · `TF010` non-unit normal · `TF011` degenerate triangle · `TF012` index out of range · `TF013` winding mismatch (warn) · `TF014` bad accessor · `TF015` bad structure · `TF016` bad node graph · `TF018` bad material · `TF020`–`TF023` budgets (tris/bytes/parts/max-dim) · `TF030` tiny · `TF031` flat · `TF032` huge · `TF040` missing normals · `TF041` no materials (info) · `TF042` unused material (info) · `TF043` alpha material (info) · `TF044` duplicate material name · `TF045` texture without UVs.

## Agent-native workflow

```bash
tideforge skill                     # list the 8 focused skills (name, description, line count)
tideforge skill tideforge-reference # print one skill (front door: tideforge)
tideforge skill --install           # write all 8 skills for Claude Code, Codex, OpenCode user skill dirs
tideforge skill --install tideforge tideforge-reference   # install only selected skills
# or copy skills/<name>/SKILL.md into your project's .agents/skills/<name>/
```

The 8 skills live in `skills/<name>/SKILL.md`, are embedded byte-identically in the CLI/binary (`src/skills-data.ts`, regenerated with `npm run skills:sync`), and are enforced by tests:

| Skill | Use when |
| --- | --- |
| `tideforge` | Front door / router: fast path, hard rules, command sheet, skill map |
| `tideforge-reference` | Look-before-you-model ritual: fetch 3–6 real web images, view them all, write the reference block, reduce to 3–6 primitives, compare renders back |
| `tideforge-recipe` | Writing/editing a recipe: API one-pager, shape patterns, clean-geometry rules |
| `tideforge-materials` | Picking colors/roughness/metallic/textures; copy-paste PBR palette presets |
| `tideforge-look` | Reading `views.png`, choosing `view` angles/modes, camera presets, stop rule |
| `tideforge-debug` | Any `TFxxx` gremlin → cause → fix, budget cuts, winding/normals, 3-strike rule |
| `tideforge-workflow` | Command loop, token discipline, finish checklist, report template |
| `tideforge-mcp` | MCP config snippets, tool map, compact call order |

Typical agent loop: load `tideforge` + the needed skill → fetch and view 3–6 reference images → `tideforge new <name> --template <t>` → edit the recipe → `tideforge quick recipes/<name>.ts` → open `views.png`, compare with the references, fix the biggest mismatch (≤3 passes) → report honestly.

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

Tools: `tideforge_skill` (list the 8 skills or fetch one), `tideforge_build`, `tideforge_view`, `tideforge_check`, `tideforge_inspect`, `tideforge_compare`, `tideforge_api`, `tideforge_lessons`. Results are compact JSON (stats/files/gremlins/ASCII on request) so agents don't burn context on full manifests. Approval of lessons is intentionally **not** exposed over MCP — only a human runs `tideforge learn approve`.

Token-saving loop: `tideforge new` → `tideforge quick recipe.ts` (3 lines + `next:` hint) → fix gremlins from their `fix:` hints → open the one `views.png` → `tideforge view` only for a close-up or another angle → `--against prevDir` before changing an approved asset.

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

`node scripts/build-tiny.mjs` (or `npm run binary`) bundles the CLI once with Bun, then embeds it in **QuickJS 2025-09-13** (vendored under `native/quickjs/`, MIT) together with a small portable C host (`native/host.c`, `native/prelude.js`). Output `dist/tideforge` is one **~3 MB** executable (static on Linux) that:

- runs all commands (`new/quick/build/view/check/inspect/compare/mcp/skill/learn`) with Node/Bun/Python absent from `PATH` and a clean `HOME`;
- loads external TypeScript recipes with its own TS type stripper for the recipe subset (Node source uses `module.stripTypeScriptTypes`);
- spawns parallel preview/tile workers by re-executing itself, and speaks MCP over stdio;
- produces byte-identical GLB/glTF/OBJ/STL/PLY + manifest output and pixel-identical previews to Node source (checked by `npm run parity`).

Targets: Linux x64 + arm64 (`-static`), macOS universal (arm64 + x86_64, `TIDEFORGE_UNIVERSAL=1`), Windows x64 (MinGW-w64 gcc + zlib). CI builds and parity-tests all four. `npm run binary:bun` keeps the old ~105 MB Bun-compiled single file for comparison.

Verified with `env -i PATH=/usr/bin:/bin HOME=/tmp/opencode/tf-cleanhome ./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report --ascii`.

## Project layout

```
ROADMAP.md         general asset-builder plan: Phases A–F across props, furniture, vehicles, characters, architecture, environments, tiny binary
BLUEPRINT.md       living system map (skills, CLI, MCP tools, modules) — tests enforce drift
skills/            8 focused agent skills (front door skills/tideforge/SKILL.md), embedded byte-identically in src/skills-data.ts
src/core.ts        math, color, textures, materials, scene DSL, compiler, camera presets, quatLookAt
src/geometry.ts    box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude, flat/merge helpers
src/formats.ts     GLB/glTF(+embedded PNG textures + cameras), OBJ/MTL, STL, PLY, format readers
src/texture-data.ts generated base64 PNGs for the 5 procedural textures (npm run textures:sync)
src/diagnose.ts    validation, checks, gremlin catalogue, inspect, report, snapshot compare
src/render.ts      rasterizer, SSAO, mipmapped textures, preview modes, views sheet, fixed cameras, sheets, label text, PNG encoder
src/font-atlas.ts  embedded Lato glyph atlas (OFL) for preview labels — no runtime fonts
src/build.ts       binary-ready recipe loader, build pipeline, parallel preview workers, manifest/report, check, custom views
src/cli.ts         terse CLI (new, quick, build, view, check, inspect, compare, mcp, skill, learn)
src/mcp.ts         skill catalog/installer, stdio MCP server, API reference
src/skills-data.ts generated from skills/*/SKILL.md (never edit by hand; run npm run skills:sync)
src/templates.ts   starter recipes for tideforge new (prop, furniture, vehicle, building, character)
src/learn.ts       gated lesson store, eval suite, versioned approve/revert
src/index.ts       public API surface (recipes import from "tideforge")
native/quickjs/    vendored QuickJS 2025-09-13 (MIT) — JS engine for the tiny binary
native/host.c      portable C host (POSIX + Win32): fs, sha256, zlib, spawn, stdin, event loop
native/prelude.js  Node API shims + TS recipe stripper embedded before the CLI bundle
scripts/build-tiny.mjs     tiny binary builder (Bun bundle + QuickJS + C host → dist/tideforge)
scripts/parity-tiny.mjs    Node ↔ tiny parity suite (outputs, commands, workers, MCP, gates)
scripts/sync-textures.mjs  regenerates src/texture-data.ts
scripts/build-binary.mjs   legacy Bun single-executable builder (npm run binary:bun)
scripts/build-npm.mjs      npm package bundler
scripts/sync-skills.mjs    regenerates src/skills-data.ts from skills/*/SKILL.md
recipes/sloop_hull.ts      full proof asset (72 parts, 6,354 tris, 12 materials)
examples/lantern.ts        small prop with emissive glass, textures and camera presets
examples/garden_bench.ts   furniture with merged slats + iron frame
docs/media/                README renders (turntable GIF, views, hero, turnaround, diagnostics, gallery)
licenses/Lato-OFL.txt      license for the embedded preview font
tests/unit.test.ts         core/geometry/scene/formats/checks/render/camera/recipe tests
tests/pipeline.test.ts     loader, build extras, formats round-trip, compare, gremlins, ASCII/diag
tests/agent.test.ts        skills/drift guards, templates/new, quick, MCP, CLI, learn gating
tests/cpp/ + tests/integration/   C++ GltfLoader compatibility harness
```

## Verification

Requires Node >= 22.18 (CI runs 22.18, 24 and 26):

```bash
node --test tests/*.test.ts
# tests 60 · pass 60 · fail 0 (~35s)
npm run skills:sync                         # after editing any skills/<name>/SKILL.md
npm run textures:sync                       # after editing texturePattern or encodePng
npm run binary                              # → dist/tideforge (~3 MB, clean-env smoke)
npm run parity                              # 14 Node ↔ tiny parity checks (--gates adds size/speed gates)

node src/cli.ts build recipes/sloop_hull.ts --format all --preview all --report
node src/cli.ts quick examples/lantern.ts
node src/cli.ts view examples/lantern.ts --camera closeup
node src/cli.ts inspect out/sloop_hull/sloop_hull.glb

bash tests/integration/verify-in-isla-loader.sh
# PASS (C++ GltfLoader reads 6042 vertices, 6354 triangles, 72 primitives, 85 nodes, 12 materials)
```

Measured on the tiny binary (clean `env -i`; dev laptop was CPU-throttled at 800 MHz during these runs): sloop `check` 0.81s, default sloop build (GLB + manifest) 0.59s wall, 256px fast `view` 4.07s; on an idle clock the same gates measured check 0.4–0.7s, build 0.4s, view 3.4–4.4s. Previews render in parallel worker processes; binary size is 3.06 MB on Linux x64 (static), built from vendored QuickJS + a small C host. The old Bun-compiled single binary measured 104.6 MB and is still available via `npm run binary:bun`. Example gallery below — rendered by the same preview pipeline:

| Garden bench — `examples/garden_bench.ts` | Storm lantern — `examples/lantern.ts` |
| --- | --- |
| <img src="docs/media/bench.png" width="380" alt="Garden bench render"> | <img src="docs/media/lantern.png" width="380" alt="Storm lantern render"> |

## Honest limits

- The renderer is a CPU rasterizer (no PBR image-based lighting, no runtime lights beyond the fixed studio rig, no shadows across transparent parts); previews are for validation and presentation, not offline film rendering.
- Procedural textures are tileable greyscale patterns chosen by name; recipes cannot upload arbitrary image files.
- Single-file recipes only: no relative imports inside recipes (keeps the binary loader simple and deterministic).
- Deterministic bytes are guaranteed within a runtime. Node source and the tiny binary match byte-for-byte on GLB/manifest/all formats in the parity suite (the prelude mirrors V8's `Math.hypot`); preview PNGs are pixel-identical but compressed bytes can differ (Node zlib vs system zlib).
- Scope for v0.1.0 is static geometry and materials. Keyframe animation, skeletal rigging/skinning and explorable architecture/environments are planned in [ROADMAP.md](ROADMAP.md) (Phases B–D); adaptive tessellation and Draco/KTX2 compression are not planned yet.
- The tiny binary embeds QuickJS (interpreter, no JIT), so heavy renders are a few times slower than Node/Bun; previews compensate with parallel tile workers. macOS universal and Windows x64 builds are produced and parity-checked in CI; `npm run binary:bun` keeps the legacy ~105 MB Bun-compiled executable.

## Roadmap

The general asset-builder plan (props, furniture, vehicles, characters, architecture, environments) lives in [`ROADMAP.md`](ROADMAP.md). Phase A (default four-angle 2K previews, `view` angles, camera presets) and Phase A2 (8 focused skills, reference ritual, `new` templates, `quick` loop, skill MCP tool) are shipped; Phase F (tiny ~3 MB binary via embedded QuickJS + portable C host) is shipped for Linux x64/arm64, macOS universal and Windows x64; Phases B–E cover kinematic animation, skeletal rigging/skinning, explorable spaces, and field-ready docs/validation/release.

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`). See `LAUNCH.md` for the launch kit.
