# Tideforge CLI reference

Use the standalone binary as `tideforge <command>` (or `./tideforge <command>` / `./tideforge.exe`; no Node needed), or run from a clone with `node src/cli.ts <command>` (Node.js ≥ 22.18, zero dependencies). Prebuilt binaries for Linux x64/arm64, macOS universal and Windows x64 are attached to GitHub Releases with `SHA256SUMS`.

## Commands

```
tideforge new [<template> <name>] [options]  Scaffold a realistic textured recipe (lantern, bench, crate, house)
tideforge quick <recipe.ts> [options]        Check + GLB + fast 1K views.png + inspect, terse with next: hint
tideforge build <recipe.ts...> [options]     Build asset(s). Default writes GLB + manifest.json only.
tideforge view <recipe.ts> [options]         Render one angle or a recipe camera preset to PNG
tideforge check <recipe.ts...> [--json]      Compile + validate, write nothing
tideforge inspect <file...> [--json] [--ascii]  Diagnose .glb .gltf .obj .stl .ply
tideforge compare <before> <after> [--json]  Diff two builds (dir or manifest.json); exit 1 on regression
tideforge mcp                                Start stdio MCP server
tideforge skill [name] [--install [names...]]    List, print or install the 8 agent skills
tideforge learn <list|add|eval|approve|reject|revert|prompt> [args]
tideforge refs "<subject>" [--name SLUG] [--n N] [--out DIR] [--again]
tideforge --help | --version
```

### `new`

Scaffolds a realistic, textured, budgeted starter recipe so agents edit specific parts instead of authoring a recipe from zero. With no args, lists the templates; `--json` prints the catalog.

```
tideforge new <template> <name> [--out DIR] [--quick] [--json] [--quiet]
```

Templates: `lantern`, `bench`, `crate`, `house`. Writes `<out>/<name>.ts` (default `recipes/<name>.ts`) with palette, camera views, `// REFERENCE ... assumed: true`, bevels and textures on every major surface; refuses to overwrite an existing file. Names are lowercase snake_case (`wooden_chest`). `--quick` runs `quick` on the new recipe in the same command: line 1 `new <file> (<template> template)`, then the usual 3 quick lines. Each template builds with 0 errors and ≥3 textured materials.

### `quick`

Options: `--out DIR` (default `out/<name>`), `--against PATH` (regression check), `--json`, `-q`.

Compiles, writes the GLB + manifest, renders the fast 1024² four-angle `views.png` and inspects the written GLB, printing three terse lines: `ok <name> Nt Nv KB Np Nm Ns → dir`, `out <glb> + <views.png> (1024px fast)`, `next: …`. On a check/regression failure it prints the gremlin lines plus `next: fix TFxxx …` and exits 1; usage/IO errors exit 2. `--json` returns one compact object (`ok, name, out, files, stats, bounds, gremlins, comparison?, next, ms`).

### `refs`

Fetches 4 real reference photos for a subject from general web image results (no API key) and combines them into one numbered 2048×2048 contact sheet, e.g. `tideforge refs "storm lantern" --name lantern`.

| Option | Meaning |
| --- | --- |
| `--name SLUG` | Folder under `/tmp/tideforge-refs/` (default: slug of the subject); on Windows under `%TEMP%/tideforge-refs/`. |
| `--n N` | Number of photos on the sheet, 1–12 (default 4 → 2×2 numbered tiles). |
| `--out DIR` | Exact output folder (overrides `--name`). |
| `--again` | Skip photos already shown in this folder and pull the next fresh ranked batch. |

Writes `refs.png` (2048×2048, row-major numbered tiles 1..N), individual `ref1.jpg` … `refN.jpg` (or `.png`), `sources.txt` (title, site and source page per photo) and hidden `.seen.json` (shown-result history for `--again`; delete it to reset). Never writes into the repo. Only JPEG and PNG are decoded (pure TS, same in Node and the tiny binary); WebP/AVIF/GIF candidates are skipped and the next candidate URL or ranked result fills in until N decodable, non-duplicate photos are collected. Search results skip banners/panoramas and duplicate URLs; candidate URLs are tried mid-size preview → original → thumbnail in parallel batches. `--again` skips results already shown in that folder and continues down the ranked results; when nothing fresh remains it exits 1 with a `next:` hint. Node source uses built-in `fetch`; the single binary calls system `curl` on `PATH`. On failure it exits 1 with a `next:` fallback (your own image tools or `curl` a known URL); usage errors exit 2.

### `build` options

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
| `--lighting NAME` | Beauty lighting preset: `studio` (default), `sun`, `overcast`, `dramatic`. |
| `--exposure N` | Exposure multiplier 0.05–8 applied before ACES tone mapping (default 1). |
| `--home DIR` | Lessons store dir (default `~/.tideforge`, or `TIDEFORGE_HOME`). |
| `-q, --quiet` | Exit code only. |

### `view` options

| Option | Meaning |
| --- | --- |
| `--azimuth LIST` | Azimuth in degrees, comma list (default `-35`; e.g. `-35,55,145,235`). |
| `--elevation N` | Elevation in degrees, -89..89 (default 19). |
| `--fov N` | Vertical FOV in degrees (default 30; recipe cameras keep their own). |
| `--size N` | Square output edge 64–4096 (default 1024). |
| `--camera NAME` | Render a recipe `views` preset (eye/target/fov) instead of azimuth/elevation. |
| `--mode MODE` | `beauty`, `wireframe`, `normals`, `albedo`, `uv`, `clay` (default `beauty`). |
| `--no-ground` | Omit the studio floor/shadow in beauty mode. |
| `--lighting NAME` | Beauty lighting preset: `studio` (default), `sun`, `overcast`, `dramatic`. |
| `--exposure N` | Exposure multiplier 0.05–8 applied before ACES tone mapping (default 1). |
| `--fast` | `ssaa=1` + faster PNG encoding. |
| `--out DIR` / `--json` / `-q` | Output dir (default `out/<name>`) / one JSON object / exit code only. |

`view` writes `view_az<az>_el<el>.png` per angle or `view_<camera>.png` for a preset and prints one terse line per file: `ok lantern view az 120 el 30 1024x1024 1.20s → out/lantern/view_az120_el30.png`.

## Output and exit codes

`0` ok · `1` asset/check/regression failure · `2` usage or IO error. Default stdout is one line: `ok name Nt Nv KB Ns → path`; issues print as compact `err|warn TFxxx … | fix: …` lines. Extra files print on one `out dir: …` line.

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

Previews render in parallel worker processes: whole-image workers for hero/sheet/diagnostics, and four hidden `__views_tile` workers whose raw RGBA tiles are composed into `views.png` in the parent (`--preview all` costs roughly the slowest image). Set `TIDEFORGE_SERIAL_PREVIEWS=1` to force serial rendering. Legacy textures and PBR maps are sampled through authored UVs with cached mip chains; normal maps perturb the tangent frame (OpenGL +Y-up) and ORM maps drive AO, roughness and metallic. Beauty/clay walk per-pixel GGX specular (height-correlated Smith visibility, Schlick Fresnel, energy-conserving diffuse) + analytic softbox environment reflections, resolve supersamples in linear HDR with SSAO and exposure, then ACES tone-map (Hill RRT+ODT fit) to sRGB; `--lighting` picks the camera-relative rig (`studio`, `sun`, `overcast`, `dramatic`). SSAO uses precomputed sample offsets, sheet labels use an embedded Lato bitmap atlas (`src/font-atlas.ts`, OFL — no runtime fonts), and PNG uses unfiltered scanlines with tuned zlib levels (4, or 1 with `--fast`).

## Inspect and gremlin codes

`inspect` works on every supported format: GLB, glTF (+ external `.bin` or data URI), OBJ (+ `.mtl`), binary/ASCII STL, binary/ASCII PLY. It checks container structure, accessors (including `TEXCOORD_0`/`TANGENT` and embedded PNG headers), node graph, indices, normals, UVs, tangents, winding, degenerates, bounds and budgets, and reports materials (map flags), texture inventory/bytes, texel density, top parts, sha256 and optional ASCII.

Stable gremlin codes: `TF001` non-finite · `TF002` empty geometry · `TF003` bad container · `TF010` non-unit normal · `TF011` degenerate triangle · `TF012` index out of range · `TF013` winding mismatch (warn) · `TF014` bad accessor · `TF015` bad structure · `TF016` bad node graph · `TF018` bad material · `TF020`–`TF023` budgets (tris/bytes/parts/max-dim) · `TF030` tiny · `TF031` flat · `TF032` huge · `TF040` missing normals · `TF041` no materials (info) · `TF042` unused material (info) · `TF043` alpha material (info) · `TF044` duplicate material name · `TF045` texture without UVs · `TF046` bad UVs · `TF047` bad tangents · `TF048` texture budget (only when `budget.textureCount`/`textureBytes` is set).

## Agent workflow

```bash
tideforge new crate wooden_chest --quick   # scaffold template + build + preview in one command
tideforge skill                     # list the 8 focused skills (name, description, line count)
tideforge skill tideforge-reference # print one skill (front door: tideforge)
tideforge skill --install           # write all 8 skills for Claude Code, Codex, OpenCode user skill dirs
tideforge skill --install tideforge tideforge-reference   # install only selected skills
# or copy skills/<name>/SKILL.md into your project's .agents/skills/<name>/
npm run audit:workflow              # workflow audit: skill tokens, fast-path steps, template quality, timings
```

The 8 skills live in `skills/<name>/SKILL.md` and are embedded byte-identically in the CLI/binary (`src/skills-data.ts`, regenerated with `npm run skills:sync`):

| Skill | Use when |
| --- | --- |
| `tideforge` | Start here: self-contained fast path (scaffold or edit → quick → 7-question QA → report), full API cheat sheet, starter recipe, primitive chooser, palettes, quick fixes, skill map. One load covers the normal task |
| `tideforge-reference` | Look-before-you-model ritual: 4 numbered reference photos in one 2K `refs.png` sheet (fast key-free fetch; `--again` pulls a fresh batch) → size anchors → REFERENCE block → compare loop; `assumed: true` fallback offline |
| `tideforge-recipe` | Part breakdown menus (crate, table, chair, barrel, lantern, sword, car, house, tree, character), realistic layered starter recipe, realism/detail pass, shape patterns, common mistakes |
| `tideforge-materials` | Complete copy-paste `palette: {}` blocks (wooden prop, furniture, vehicle, building, lantern) with textures on major surfaces + roughness/metallic/texture/alpha rules |
| `tideforge-look` | 7-question visual QA including materials/textures/toy-look check, defect → fix table, `view` angles/modes, stop rule |
| `tideforge-debug` | Common recipe mistakes first, then every `TFxxx` gremlin → cause → fix, budget cuts, 3-strike rule |
| `tideforge-workflow` | Edit-with-`--against` regression, token discipline, finish checklist, report template |
| `tideforge-mcp` | MCP config snippets, 9-tool map, compact call order |

Skills spell commands as `./tideforge …` (standalone binary in your workspace folder); from a source checkout without the binary substitute `node src/cli.ts …`.
Typical agent loop: load `tideforge` alone → `new <template> <name> --quick` or write `recipes/<name>.ts` from the starter recipe → real-world object with image tools/network: `refs` 4 photos in one labeled 2K sheet and write the `REFERENCE` block (`tideforge-reference` has the full ritual; `--again` gets a fresh batch) → open the one `views.png`, fix the biggest mismatch (≤3 blockout passes) → one realism/detail pass (textures on every major surface, secondary forms, hardware, wear) → report honestly. Offline or no image tools: keep `assumed: true` and continue.

### MCP server

Stdio, newline-delimited JSON-RPC 2.0, zero dependencies:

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

Tools: `tideforge_skill` (list the 8 skills or fetch one), `tideforge_new` (scaffold template recipe), `tideforge_build`, `tideforge_view`, `tideforge_check`, `tideforge_inspect`, `tideforge_compare`, `tideforge_api`, `tideforge_lessons`. Results are compact JSON (stats/files/gremlins/ASCII on request) so agents don't burn context on full manifests. Approval of lessons is intentionally **not** exposed over MCP — only a human runs `tideforge learn approve`.

Token-saving loop: `tideforge_new {template, name}` (or write the recipe from the skill starter) → `tideforge_build {recipe, preview:"views", fast:true}` → fix gremlins from their `fix:` hints → open the one `views.png` → `tideforge_view` only for a close-up or another angle → `against` before changing an approved asset.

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

`npm run binary` (`node scripts/build-tiny.mjs`) bundles the CLI once with Bun, then embeds it in **QuickJS 2025-09-13** (vendored under `native/quickjs/`, MIT) together with a small portable C host (`native/host.c`, `native/prelude.js`). Output `dist/tideforge` is one **~3 MB** executable (static on Linux) that:

- runs all commands (`quick/build/view/check/inspect/compare/mcp/skill/learn/refs`) with Node/Bun/Python absent from `PATH` and a clean `HOME`;
- fetches, decodes (JPEG/PNG) and composes the single `refs.png` contact sheet in `refs` through system `curl` on `PATH` (Node source uses built-in `fetch`); missing `curl` exits 1 with a `next:` fallback, and no other command needs network or `curl`; PNG inflate and all image decoding run in pure JS/TS (no native image deps);
- loads external TypeScript recipes with its own TS type stripper for the recipe subset (Node source uses `module.stripTypeScriptTypes`);
- spawns parallel preview/tile workers by re-executing itself, and speaks MCP over stdio;
- produces byte-identical GLB/glTF/OBJ/STL/PLY + manifest output on Linux and Apple Silicon (tight float tolerance on Windows and Intel macOS) and pixel-identical previews to Node source (checked by `npm run parity`).

Targets: Linux x64 + arm64 (`-static`), macOS universal (arm64 + x86_64, `TIDEFORGE_UNIVERSAL=1`), Windows x64 (MinGW-w64 gcc + zlib). CI builds and parity-tests all four. Publishing a `v*` tag runs `.github/workflows/release.yml`, builds all four, writes `SHA256SUMS`, and creates a GitHub Release with assets `tideforge-linux-x64`, `tideforge-linux-arm64`, `tideforge-macos-universal`, `tideforge-windows-x64.exe`. End users need none of the build tools; building from source still requires Node ≥ 22.18, Bun and a C compiler with zlib (maintainers only).

Speed/size gates enforced by `npm run parity -- --gates`: binary ≤ 20 MB (measured ~3.6 MB on Linux x64), `check` ≤ 1 s, default sloop build ≤ 2 s, hero-lantern `view --size 256 --fast` ≤ 8 s.

## Project layout

```
src/core.ts        math, color, textures, materials, scene DSL, compiler, camera presets, quatLookAt
src/geometry.ts    box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude, authored UVs, tangents, flat/merge helpers
src/maps.ts        procedural albedo/normal/ORM map data + deterministic pure-JS PNG encoder
src/formats.ts     GLB/glTF(+embedded PNG maps/tangents + cameras), OBJ/MTL(+PNG sidecars), STL, PLY, format readers
src/texture-data.ts generated base64 PNGs for the 10 legacy procedural textures (npm run textures:sync)
src/diagnose.ts    validation, checks, gremlin catalogue, inspect (UV/tangent/map/texture stats), report, snapshot compare
src/render.ts      rasterizer, SSAO, UV map sampling (albedo/normal/ORM), preview modes, views sheet, fixed cameras, sheets, label text, PNG encoder
src/font-atlas.ts  embedded Lato glyph atlas (OFL) for preview labels — no runtime fonts
src/build.ts       recipe loader, build pipeline, parallel preview workers, manifest/report, check, custom views
src/cli.ts         terse CLI (quick, build, view, check, inspect, compare, mcp, skill, learn, refs)
src/refs.ts        key-free reference fetcher: search → decode → ranked fill → 2K numbered refs.png + --again
src/contact-sheet.ts  2K labeled 2×2 contact-sheet compositor for reference photos
src/jpeg.ts        pure-TS JPEG decoder (baseline + progressive, chroma subsampling, EXIF orientation)
src/png.ts         pure-TS PNG decoder (zlib inflate; filters, Adam7, 1/2/4/8/16-bit, palette, tRNS)
src/image.ts       image format sniffing + unified JPEG/PNG decode wrapper
src/mcp.ts         skill catalog/installer, stdio MCP server, API reference
src/skills-data.ts generated from skills/*/SKILL.md (never edit by hand; run npm run skills:sync)
src/learn.ts       gated lesson store, eval suite, versioned approve/revert
src/templates.ts   realistic textured starter templates for `tideforge new`
src/index.ts       public API surface (recipes import from "tideforge")
native/quickjs/    vendored QuickJS 2025-09-13 (MIT) — JS engine for the tiny binary
native/host.c      portable C host (POSIX + Win32): fs, sha256, zlib, spawn, stdin, event loop
native/prelude.js  Node API shims + TS recipe stripper embedded before the CLI bundle
scripts/build-tiny.mjs     tiny binary builder (bun bundle + QuickJS + C host → dist/tideforge)
scripts/parity-tiny.mjs    Node ↔ tiny parity suite (outputs, commands, workers, MCP, gates)
scripts/build-npm.mjs      npm package bundler (dist/npm/cli.js + index.js)
scripts/sync-skills.mjs    regenerates src/skills-data.ts from skills/*/SKILL.md
scripts/sync-textures.mjs  regenerates src/texture-data.ts from texturePattern + encodePng
skills/            8 focused agent skills (front door skills/tideforge/SKILL.md), embedded byte-identically in src/skills-data.ts
recipes/sloop_hull.ts      full proof asset (72 parts, 6,354 tris, 12 materials)
recipes/m1_abrams.ts       showcase: M1 Abrams main battle tank (37,396 tris, 256 parts)
recipes/grand_castle.ts    showcase: grand medieval royal castle (37,052 tris, 69 parts)
recipes/cafe_racer.ts      showcase: café racer motorcycle (29,248 tris, 192 parts)
recipes/f22_raptor.ts      showcase: F-22 Raptor fighter jet (9,064 tris, 150 parts)
recipes/lighthouse.ts      showcase: harbour lighthouse (13,032 tris, 43 parts)
examples/lantern.ts        hero storm lantern prop with PBR maps, wire cage, louvered vent hood and camera presets
examples/garden_bench.ts   furniture with merged slats + iron frame
examples/lambo_gt.ts       vehicle: 92-part wedge supercar, loft body, glass canopy, merged wheels
examples/gear_mannequin.ts SDF-sculpted gear mannequin: garments, vest, pack, helmet, rifle and boots
examples/hero_operator.ts  full v0.4.0 pipeline: rigged SDF hero, baked helmet maps, LODs, collision proxies, idle/aim/walk clips
docs/CLI.md        this file
docs/API.md        recipe API reference
docs/GALLERY.md    full render gallery (linked from README)
docs/media/        showcase renders (m1-abrams.gif turntable + grand-castle, cafe-racer, f22-raptor, lighthouse hero tiles)
licenses/Lato-OFL.txt      license for the embedded preview font
tests/unit.test.ts         core/geometry/scene/formats/checks/render/camera/recipe tests
tests/pipeline.test.ts     loader, build extras, formats round-trip, compare, gremlins, ASCII/diag, texture drift
tests/agent.test.ts        skills/content contracts, quick, MCP, CLI, learn gating
tests/maps.test.ts         UV/tangent conventions, PBR map data/PNG, glTF/OBJ maps, texture budget, UV preview
```

## Development

Requires Node.js ≥ 22.18 (CI runs 22.18, 24 and 26):

```bash
node --test tests/*.test.ts
npm run skills:sync                         # after editing any skills/<name>/SKILL.md
npm run textures:sync                       # after editing texturePattern or encodePng
npm run binary                              # → dist/tideforge (~3 MB, clean-env smoke)
npm run parity -- --gates                   # 18 Node ↔ tiny parity checks + 4 gates (size/speed)
git tag v0.2.0 && git push origin v0.2.0    # publishes the 4 binaries + SHA256SUMS release (maintainers)

node src/cli.ts build recipes/sloop_hull.ts --format all --preview all --report
node src/cli.ts quick examples/lantern.ts
node src/cli.ts view examples/lantern.ts --camera closeup
node src/cli.ts inspect out/sloop_hull/sloop_hull.glb
```

Clean-environment check for the tiny binary:

```bash
env -i PATH=/usr/bin:/bin HOME=/tmp/tideforge-cleanhome ./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report --ascii
```

## Honest limits

- The renderer is a CPU rasterizer with GGX + analytic studio environment lighting and exposure presets (`--lighting studio|sun|overcast|dramatic`), but no HDRI/image-based lighting or runtime scene lights, and no shadows across transparent parts; previews are for validation and presentation, not offline film rendering.
- Procedural textures are 16 tileable patterns (`wood`, `metal`, `fabric`, `stone`, `brick`, `concrete`, `rust`, `leather`, `paint`, `skin`, `nylon`, `ripstop`, `denim`, `rubber`, `camo`, `checker`) chosen by name, plus 17 pure-code `materialPreset()` character/gear materials. The legacy `texture` field emits a 128 px albedo PNG; `maps: { albedo?, normal?, orm?, normalScale? }` (with `mapSize` 256–2048) generates PBR albedo, tangent-space normal (OpenGL +Y-up) and packed ORM maps on authored UVs, plus tangents for normal-mapped meshes. `unwrapAtlas()` + `bakeMaps()` generate code-only atlas UVs and high→low albedo/normal/ORM maps for `MaterialSpec.baked` (embedded as PNGs). Recipes cannot upload arbitrary image files yet. Realistic output comes from combining maps/textures with good geometry, bevels, secondary forms, detail and reference-matched PBR values.
- Single-file recipes only: no relative imports inside recipes (keeps the binary loader simple and deterministic).
- Deterministic bytes are guaranteed within a runtime. Node source and the tiny binary match byte-for-byte on GLB/manifest/all formats on Linux and Apple Silicon (Windows and Intel macOS: mesh floats within a small tolerance); preview PNGs are pixel-identical but compressed bytes can differ (Node zlib vs system zlib).
- Scope for v0.4.0 adds SDF character/garment/tactical gear kits, auto-UV unwrap + high→low map baking, LOD chains and collision proxies, and a humanoid rig with automatic skinning plus glTF rotation/translation clips (`idle` / `aim` / `walk` presets). Still missing: morph targets, external photo texture files and explorable architecture/environments; previews do not play animation clips. No animation state machines/blending, scale tracks, adaptive tessellation or Draco/KTX2 compression. Previews use a fixed CPU studio rig; final photorealism depends on recipe detail and the HDRI/PBR lighting of the engine viewing the GLB.
- The tiny binary embeds QuickJS (interpreter, no JIT), so heavy renders are a few times slower than Node/Bun; previews compensate with parallel tile workers. macOS universal and Windows x64 builds are produced and parity-checked in CI. Reference image search (`refs`) depends on a live external image-search page and needs network; in the binary it also needs system `curl` (macOS, Windows 10+ and most Linux ship it). `refs` decodes only JPEG and PNG (pure TS) and skips WebP/AVIF/GIF candidates; its 2K composite is a reference contact sheet, not a game-ready texture.
