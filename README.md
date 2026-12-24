<div align="center">

# Tideforge

### Code in, 3D asset out.

A zero-dependency TypeScript procedural 3D asset builder for humans and AI agents.
One self-contained recipe → game-ready **GLB** (plus glTF, OBJ, STL, PLY), CPU-rendered previews, actionable diagnostics and regression checks — no browser, no GPU, no Python, no `npm install`.

[![CI](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml/badge.svg)](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >= 22.18](https://img.shields.io/badge/node-%3E%3D22.18-5fa04e.svg)](package.json)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
![Single binary](https://img.shields.io/badge/single_binary-~3_MB-blueviolet.svg)

<img src="docs/media/turntable.gif" width="520" alt="360° turntable of the 72-part sloop hull built from one TypeScript recipe">

<sub>The 72-part sloop hull from `recipes/sloop_hull.ts`, built and rendered by Tideforge's own CPU renderer.</sub>

</div>

---

## Get started — pick your path

### 1 · Clone the repo (Node ≥ 22.18, zero install)

Best if you have Node.js: no build step, no dependencies, nothing to install:

```bash
git clone https://github.com/satoshiutano-svg/tideforge.git
cd tideforge

node src/cli.ts new crate --template prop      # → recipes/crate.ts
node src/cli.ts quick recipes/crate.ts         # check + GLB + fast views.png + inspect
node src/cli.ts check recipes/sloop_hull.ts
node src/cli.ts build recipes/sloop_hull.ts    # → out/sloop_hull/sloop_hull.glb + manifest.json

node src/cli.ts build examples/lantern.ts --format all --preview all --report
node src/cli.ts view examples/lantern.ts --camera closeup --size 1024
node src/cli.ts inspect out/lantern/lantern.glb
```

### 2 · Single binary (~3 MB, no Node needed)

Best if you want one portable executable — Linux x64/arm64 (static), macOS universal, Windows x64:

```bash
# from a clone, build it locally (needs Bun 1.4+ once to bundle + a C compiler with zlib)
npm run binary                                 # → dist/tideforge (~3 MB)
./dist/tideforge build recipes/sloop_hull.ts --preview all
./dist/tideforge --help
```

CI builds and parity-tests all four binaries on every run — grab the artifact for your OS from the [latest CI run](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml), or build locally with `npm run binary`.

### Or let your agent do it — copy-paste prompt

```text
Set up Tideforge (procedural 3D asset builder) from https://github.com/satoshiutano-svg/tideforge and use it for my 3D asset.

1. Clone the repo into a workspace folder: git clone https://github.com/satoshiutano-svg/tideforge.git && cd tideforge
   Do not npm install anything. Run the CLI as `node src/cli.ts` (requires Node >= 22.18).
   If I ask for the single binary, build it with `npm run binary` (needs Bun and a C compiler) and use ./dist/tideforge instead.
2. Read skills/tideforge/SKILL.md (the front door), then load the other skills you need from skills/<name>/SKILL.md or via `node src/cli.ts skill <name>`.
3. Follow the tideforge-reference ritual before modeling: fetch 3–6 real reference images, view them all, write the REFERENCE block comment at the top of the recipe.
4. Create the recipe with `node src/cli.ts new <name> --template prop|furniture|vehicle|building|character`, edit it, then loop `node src/cli.ts quick recipes/<name>.ts` until it exits 0. Open out/<name>/views.png, compare with the references, fix the biggest mismatch (max 3 passes).
5. Report the final stats line, the views.png path, and honestly what still differs from the references. Never commit out/ or dist/.

My asset: <describe what you want>
```

`node src/cli.ts skill --install` copies all 8 skills into your agent's user skill directory; `node src/cli.ts mcp` serves Tideforge as a stdio MCP server.

## Highlights

- **Recipe in, real asset out.** One self-contained TS file — boxes, cylinders, cones, spheres, tori, lathes, lofts, tubes, extrusions — becomes a GLB with PBR materials, embedded procedural textures and automatic UVs. The sloop proof asset is 72 parts / 6,354 triangles and builds in ~0.2 s on Node.
- **Previews that look good on a CPU.** Z-buffered rasterizer with ACES tone mapping, supersampling, SSAO, soft studio shadows, environment reflections for metals, mipmapped textures, and a default **2K four-angle `views.png`**. `view` renders any arbitrary angle or recipe camera preset; `--preview all` adds a hero shot, a labelled 6-view turnaround and a 2×2 diagnostic sheet (wireframe / normals / albedo / UVs).
- **Gremlins, not generic errors.** Stable codes (`TF001`–`TF045`) for non-finite values, bad normals, winding mismatches, degenerate triangles, budget overflow, scale problems, missing UVs and more — each with a `fix:` hint. `inspect` reads all five formats back; `compare` and `--against` catch regressions.
- **Built for agents.** Terse output, compact `--json`, a stdio **MCP server** with 8 tools, **8 focused skills** for Claude Code / Codex / OpenCode, `new` templates, a one-command `quick` loop, and a gated lessons loop (add → eval → human approves → versioned).
- **Tiny single binary.** ~3 MB executable with no Node needed, built from embedded QuickJS 2025-09-13 + a small portable C host. Outputs are byte-identical to Node source, checked by a 14-part parity suite.
- **General purpose.** Ships are just the proof: `examples/` has a garden bench, a storm lantern and a 92-part wedge supercar. Props, furniture, vehicles, characters, architecture — if you can describe it procedurally, build it.

## Gallery

<p align="center">
  <img src="docs/media/hero.png" width="520" alt="Hero render of the 72-part sloop hull">
  <br><sub><code>hero.png</code> — hero shot, <code>--preview all</code></sub>
</p>
<p align="center">
  <img src="docs/media/views.png" width="600" alt="Default preview: 2048×2048 four-angle views sheet, four 1K renders in a 2×2 grid">
  <br><sub><code>views.png</code> — default preview: four 1K orbit angles in one 2K sheet</sub>
</p>
<p align="center">
  <img src="docs/media/turnaround.png" width="520" alt="Six-view turnaround sheet">
  <br><sub><code>sheet.png</code> — labelled 6-view turnaround</sub>
</p>
<p align="center">
  <img src="docs/media/diagnostics.png" width="520" alt="Diagnostic sheet: wireframe, normals, albedo, UV checker">
  <br><sub><code>diagnostics.png</code> — wireframe / normals / albedo / UV checker</sub>
</p>
<p align="center">
  <img src="docs/media/bench.png" width="520" alt="Garden bench render from examples/garden_bench.ts">
  <br><sub><code>bench.png</code> — garden bench, <code>examples/garden_bench.ts</code></sub>
</p>
<p align="center">
  <img src="docs/media/lantern.png" width="520" alt="Storm lantern render from examples/lantern.ts">
  <br><sub><code>lantern.png</code> — storm lantern, <code>examples/lantern.ts</code></sub>
</p>
<p align="center">
  <img src="docs/media/car.png" width="520" alt="Orange wedge supercar render from examples/lambo_gt.ts">
  <br><sub><code>car.png</code> — wedge supercar, <code>examples/lambo_gt.ts</code></sub>
</p>

## CLI at a glance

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

Full command, option, preview, MCP, skills and binary reference: [`docs/CLI.md`](docs/CLI.md).

## Recipe at a glance

```ts
import { defineAsset, group, part, box, cylinder } from "tideforge";

export default defineAsset({
  name: "crate",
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

Geometry, nodes, materials, views/cameras and budgets: [`docs/API.md`](docs/API.md).

## Skills & MCP

Eight focused skills live in `skills/<name>/SKILL.md` and are embedded byte-identically in the CLI/binary:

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

```bash
node src/cli.ts skill                       # list the 8 skills
node src/cli.ts skill tideforge-reference   # print one
node src/cli.ts skill --install             # install for Claude Code, Codex, OpenCode
node src/cli.ts mcp                         # stdio MCP server (8 tools)
```

MCP tools: `tideforge_skill`, `tideforge_api`, `tideforge_build`, `tideforge_view`, `tideforge_check`, `tideforge_inspect`, `tideforge_compare`, `tideforge_lessons`. Config snippets, the token-saving loop and the gated lessons workflow are in [`docs/CLI.md`](docs/CLI.md).

## Development

Requires Node.js ≥ 22.18 (CI runs 22.18, 24 and 26):

```bash
node --test tests/*.test.ts      # 60 tests: core, geometry, formats, diagnostics, render, CLI, MCP, skills
npm run skills:sync              # after editing any skills/<name>/SKILL.md
npm run textures:sync            # after editing texturePattern or encodePng
npm run binary                   # → dist/tideforge (~3 MB static Linux x64; needs Bun 1.4+ and a C compiler with zlib)
npm run parity -- --gates        # 14 Node ↔ tiny parity checks + size/speed gates
```

The tiny binary (`scripts/build-tiny.mjs`) bundles `src/cli.ts` once with Bun, then embeds it in vendored QuickJS (`native/quickjs/`, MIT) together with `native/prelude.js` (Node API shims + TS recipe stripper) and `native/host.c` (portable POSIX + Win32 host: fs, sha256, zlib, spawn, stdin pump, event loop). `scripts/parity-tiny.mjs` checks byte-identical GLB/glTF/OBJ/STL/PLY + manifest output, pixel-identical previews, parallel preview workers, MCP over stdio, templates, and CLI behavior against Node source.

## Honest limits

- The renderer is a CPU rasterizer (fixed studio rig, no PBR image-based lighting, no shadows across transparent parts): previews are for validation and presentation, not offline film rendering.
- Procedural textures are tileable greyscale patterns chosen by name (`wood`, `metal`, `fabric`, `stone`, `checker`); recipes cannot upload arbitrary image files.
- Single-file recipes only: no relative imports inside recipes, to keep the binary loader simple and deterministic.
- Deterministic bytes are guaranteed within a runtime. Node source and the tiny binary match byte-for-byte on GLB/manifest/all formats; preview PNGs are pixel-identical (compressed PNG bytes can differ: Node zlib vs system zlib).
- Scope for v0.1.0 is static geometry and materials. Keyframe animation, skeletal rigging/skinning and explorable architecture/environments are not in this release.
- The tiny binary embeds QuickJS (interpreter, no JIT), so heavy renders are a few times slower than Node/Bun; previews compensate with parallel worker processes. macOS universal and Windows x64 builds are produced and parity-checked in CI.

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`).
