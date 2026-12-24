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

- **Zero runtime dependencies.** Runs on Node.js >= 22.18 (native TypeScript type stripping) or as a **single ~105 MB executable** with no Node needed.
- **Fast, deterministic, seed-free.** Same recipe, same bytes in the same runtime; the sloop proof asset (72 parts, 6,354 tris) builds in ~0.2s.
- **Five formats, one parser.** Export GLB, glTF (+.bin), OBJ (+.mtl), binary STL, binary/ASCII PLY. `inspect` reads all five back into a common scene for stats, bounds, and gremlin checks.
- **Software previews that look good.** Z-buffered rasterizer with ACES tone mapping, supersampling, screen-space ambient occlusion, soft studio shadows, Fresnel/environment reflections for metals, mipmapped procedural wood/metal/fabric/stone/checker textures, a default **2K four-angle `views.png`** (four 1K orbit renders in a 2×2 grid), arbitrary-angle `tideforge view` renders, a labelled 6-view turnaround sheet with an embedded typeface, and a 2×2 diagnostic sheet (wireframe / normals / albedo / UV checker). Plus compact ASCII for terminals.
- **Gremlins, not generic errors.** Stable codes (`TF001`–`TF045`) for non-finite values, bad normals, winding mismatches, degenerate triangles, budget overflow, tiny/huge/flat scales, missing UVs, alpha-material caveats, etc. — each with a `fix:` hint.
- **General purpose.** Ships are one proof; `examples/` includes a garden bench and a storm lantern. Furniture, props, architecture, vehicles, kit-bash parts — if you can describe it procedurally, build it. Phase A–E plan for cameras, animation, rigging and explorable spaces: [`ROADMAP.md`](ROADMAP.md).
- **Agent-native.** Terse default CLI output, compact `--json`, a stdio **MCP server**, a short installable **skill** for Claude Code / Codex / OpenCode, and a **gated lessons loop** (add candidate → eval → user approves → versioned, reversible).
- **Self-contained recipes.** Recipes only `import ... from "tideforge"` and work identically from source or inside the single binary.
- **For coding agents:** `AGENTS.md` has the rules, `skills/tideforge/SKILL.md` is the canonical compact skill, and `TEST_PROMPTS.md` has six copy-paste test prompts.

## Quick start

Source (Node >= 22.18; native TypeScript type stripping):

```bash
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
node scripts/build-binary.mjs          # → dist/tideforge (Bun compile; needs bun once)
./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report
env -i PATH=/usr/bin:/bin HOME=/tmp ./dist/tideforge inspect out/sloop_hull/sloop_hull.glb
```

## CLI

```
tideforge build <recipe.ts...> [options]     Build asset(s). Default writes GLB + manifest.json only.
tideforge view <recipe.ts> [options]         Render one angle or a recipe camera preset to PNG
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
- **Budget**: default 12,000 tris / 400,000 GLB bytes / 120 parts; add `maxDimension` to cap size.
- Full compact reference: `tideforge skill`, or MCP tool `tideforge_api`.

## Previews and diagnostics

`--preview` (equivalent to `--preview views`) renders the default preview, **`views.png`**:

- `views.png` — **2K (2048×2048)** 2×2 sheet of four 1K orbit renders (azimuths −35°, 55°, 145°, 235° at 19° elevation) with small corner labels. `--views-size N` sets the overall edge; `--fast` halves it to 1024² (four 512² tiles).
- `--preview all` renders `views.png` plus:
  - `hero.png` — 1024² beauty shot with SSAO, soft shadow, reflections, texture detail.
  - `sheet.png` — 6-view turnaround (three-quarter, front, right, back, left, top) with header/stats.
  - `diagnostics.png` — 2×2 **wireframe / normals / albedo / UV checker** sheet for quick sanity checks (flat modes don't need supersampling).
- `tideforge view recipe.ts --azimuth 120 --elevation 30 --mode wireframe` — one arbitrary-angle PNG (or a comma list of azimuths) without a full build; `--camera NAME` renders a recipe `views` preset; `--mode` also takes `beauty`, `normals`, `albedo`, `uv`, `clay`.
- `--ascii` — compact shaded ASCII preview (64 columns default, 48 with `--fast`).

Previews render in parallel worker processes: whole-image workers for hero/sheet/diagnostics, and four hidden `__views_tile` workers whose raw RGBA tiles are composed into `views.png` in the parent (`--preview all` costs roughly the slowest image). Set `TIDEFORGE_SERIAL_PREVIEWS=1` to force serial rendering. Textures are sampled through cached procedural mip chains (256 → 32), SSAO uses precomputed sample offsets, specular highlights use a 1024-step table instead of per-pixel `Math.pow`, sheet labels use an embedded Lato bitmap atlas (`src/font-atlas.ts`, OFL — no runtime fonts), and PNG uses unfiltered scanlines with tuned zlib levels (4, or 1 with `--fast`).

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

Tools: `tideforge_build`, `tideforge_view`, `tideforge_check`, `tideforge_inspect`, `tideforge_compare`, `tideforge_api`, `tideforge_lessons`. Results are compact JSON (stats/files/gremlins/ASCII on request) so agents don't burn context on full manifests. Approval of lessons is intentionally **not** exposed over MCP — only a human runs `tideforge learn approve`.

Token-saving loop: `build recipe.ts --ascii` or `--json` → read one-line stats + gremlins with `fix:` hints → fix geometry/budgets before rendering → ask for eyes only when needed (`--preview` = 2K `views.png`, `--fast` = 1K; `view` for a single angle or recipe camera preset) → `--against prevDir` before changing an approved asset.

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

`node scripts/build-binary.mjs` (uses Bun 1.4 `build --compile`, output `dist/tideforge`, ~105 MB) produces one executable that:

- runs all commands (`build/check/inspect/compare/mcp/skill/learn`) with Node/Bun/Python absent from `PATH` and a clean `HOME`;
- loads external TypeScript recipes via `Bun.Transpiler` (Node source uses `module.stripTypeScriptTypes`);
- still reads/writes ordinary files in the current working directory.

Verified with `env -i PATH=/usr/bin:/bin HOME=/tmp/opencode/tf-cleanhome ./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report --ascii`.

## Project layout

```
ROADMAP.md         general asset-builder plan: Phases A-E across props, furniture, vehicles, characters, architecture, environments
src/core.ts        math, color, textures, materials, scene DSL, compiler, camera presets, quatLookAt
src/geometry.ts    box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude, flat/merge helpers
src/formats.ts     GLB/glTF(+embedded PNG textures + cameras), OBJ/MTL, STL, PLY, format readers
src/diagnose.ts    validation, checks, gremlin catalogue, inspect, report, snapshot compare
src/render.ts      rasterizer, SSAO, mipmapped textures, preview modes, views sheet, fixed cameras, sheets, label text, PNG encoder
src/font-atlas.ts  embedded Lato glyph atlas (OFL) for preview labels — no runtime fonts
src/build.ts       binary-ready recipe loader, build pipeline, parallel preview workers, manifest/report, check, custom views
src/cli.ts         terse CLI (build, view, check, inspect, compare, mcp, skill, learn)
src/mcp.ts         embedded skill text, installer, stdio MCP server
src/learn.ts       gated lesson store, eval suite, versioned approve/revert
src/index.ts       public API surface (recipes import from "tideforge")
scripts/build-binary.mjs   single-executable builder
recipes/sloop_hull.ts      full proof asset (72 parts, 6,354 tris, 12 materials)
examples/lantern.ts        small prop with emissive glass, textures and camera presets
examples/garden_bench.ts   furniture with merged slats + iron frame
skills/tideforge/SKILL.md  canonical compact agent skill (byte-identical to embedded text)
docs/media/                README renders (turntable GIF, views, hero, turnaround, diagnostics, gallery)
licenses/Lato-OFL.txt      license for the embedded preview font
tests/unit.test.ts         core/geometry/scene/formats/checks/render/camera/recipe tests
tests/pipeline.test.ts     loader, build extras, formats round-trip, compare, gremlins, ASCII/diag
tests/agent.test.ts        learn gating, skill install, MCP protocol, CLI end-to-end (previews, view)
tests/cpp/ + tests/integration/   C++ GltfLoader compatibility harness
```

## Verification

Requires Node >= 22.18 (CI runs 22.18, 24 and 26):

```bash
node --test tests/*.test.ts
# tests 53 · pass 53 · fail 0 (~12s)

node src/cli.ts build recipes/sloop_hull.ts --format all --preview all --report
node src/cli.ts view examples/lantern.ts --camera closeup
node src/cli.ts inspect out/sloop_hull/sloop_hull.glb

bash tests/integration/verify-in-isla-loader.sh
# PASS (C++ GltfLoader reads 6042 vertices, 6354 triangles, 72 primitives, 85 nodes, 12 materials)
```

Measured on the single binary (clean `env -i`): default sloop build (GLB + manifest) ~0.3s wall (~0.16s build); bare `--preview` 2K four-angle `views.png` ~3.2s wall (`--fast` 1K ~1.6s); full all-formats + views/hero/sheet/diag + report ~4.7s wall (parallel previews); single 1K `view` ~1.3s; binary build ~0.7s; binary size 104.6 MB. Example gallery below — rendered by the same preview pipeline:

| Garden bench — `examples/garden_bench.ts` | Storm lantern — `examples/lantern.ts` |
| --- | --- |
| <img src="docs/media/bench.png" width="380" alt="Garden bench render"> | <img src="docs/media/lantern.png" width="380" alt="Storm lantern render"> |

## Honest limits

- The renderer is a CPU rasterizer (no PBR image-based lighting, no runtime lights beyond the fixed studio rig, no shadows across transparent parts); previews are for validation and presentation, not offline film rendering.
- Procedural textures are tileable greyscale patterns chosen by name; recipes cannot upload arbitrary image files.
- Single-file recipes only: no relative imports inside recipes (keeps the binary loader simple and deterministic).
- Deterministic bytes are guaranteed within a runtime; Node and Bun zlib can compress embedded PNGs slightly differently, so cross-runtime GLB hashes may differ by a few hundred bytes while geometry/stats match.
- Scope for v0.1.0 is static geometry and materials. Keyframe animation, skeletal rigging/skinning and explorable architecture/environments are planned in [ROADMAP.md](ROADMAP.md) (Phases B–D); adaptive tessellation and Draco/KTX2 compression are not planned yet.

## Roadmap

The general asset-builder plan (props, furniture, vehicles, characters, architecture, environments) lives in [`ROADMAP.md`](ROADMAP.md): Phase A (default four-angle 2K previews, `view` angles, camera presets) is this release; Phases B–E cover kinematic animation, skeletal rigging/skinning, explorable spaces, and field-ready docs/validation/release.

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`). See `LAUNCH.md` for the launch kit.
