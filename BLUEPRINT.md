# Tideforge blueprint (living document)

The working map of how Tideforge fits together. **Update this file, the affected skills and
`ROADMAP.md` in the same change as the code** — tests enforce that this stays in sync.
- Why / phases / future plans: [`ROADMAP.md`](ROADMAP.md)
- Usage, examples, benchmarks, honest limits: [`README.md`](README.md)
- Agent skills: [`skills/`](skills) (front door: `skills/tideforge/SKILL.md`)

## Update rule (drift guards)

- Any change to CLI commands/flags, recipe API, output files, MCP tools, skills, source modules
  or build scripts updates this blueprint, the matching skill(s) and the roadmap status.
- Skills are authored in `skills/<name>/SKILL.md`; run `npm run skills:sync`
  (`node scripts/sync-skills.mjs`) to regenerate `src/skills-data.ts`. Tests fail if any skill
  file differs from the embedded copy or if this blueprint omits a skill, CLI command, MCP tool,
  source module or script.
- Keep measured numbers in `README.md`/`LAUNCH.md` only (this file describes structure).

## System map

```
recipe.ts (self-contained TS, imports only "tideforge")
  └─ src/build.ts       loadRecipe → evaluateRecipeSource (strip TS, inject runtime)
       └─ src/core.ts   compileAsset: nodes → parts, palette/materials, views, bounds, budget
            ├─ src/formats.ts    GLB/glTF (+images, cameras) · OBJ/MTL · STL · PLY · readers
            ├─ src/diagnose.ts   runChecks, diagnoseAsset (TFxxx gremlins), inspect, compare, report
            └─ src/render.ts     CPU rasterizer → previews + ASCII (labels via src/font-atlas.ts)
  └─ out/<name>/        asset + manifest.json (+ report.json, views.png, …)
src/cli.ts              terse CLI (commands below), preview/view workers
src/mcp.ts              stdio MCP server, skill embedded/installer, API reference
src/skills-data.ts      GENERATED from skills/*/SKILL.md (byte-identical embedded skills)
src/templates.ts        starter recipes for `tideforge new` (5 templates)
src/learn.ts            gated lessons store (add → eval → user approve/revert)
src/index.ts            public recipe API surface (recipes import from "tideforge")
native/quickjs/            vendored QuickJS 2025-09-13 (MIT) — JS engine embedded in the tiny binary
native/host.c              portable C host (POSIX + Win32): fs, sha256, zlib, spawn, stdin pump, event loop
native/prelude.js          Node API shims + TS recipe stripper embedded before the CLI bundle
scripts/build-tiny.mjs     tiny binary builder (Bun bundle + QuickJS + C host → dist/tideforge, ≤20 MB gate)
scripts/build-binary.mjs   legacy Bun single-executable builder (npm run binary:bun, ~105 MB, comparison only)
scripts/build-npm.mjs      npm package bundler (dist/npm/cli.js + index.js)
scripts/sync-skills.mjs    regenerates src/skills-data.ts from skills/*/SKILL.md
scripts/sync-textures.mjs  regenerates src/texture-data.ts from texturePattern + encodePng
scripts/parity-tiny.mjs    Node ↔ tiny parity suite (outputs, commands, preview workers, MCP, gates)
```

The tiny binary runs the same `src/cli.ts` bundle: `native/prelude.js` + `cli.cjs` are embedded
as a C byte array, executed by QuickJS inside `native/host.c`, which provides the `__native`
bindings behind the prelude's `node:fs`/`path`/`os`/`crypto`/`zlib`/`child_process`/`readline`
shims. Previews re-execute the binary itself (`process.execPath`) as parallel workers.

## Source modules

| File | Responsibility |
| --- | --- |
| `src/core.ts` | Math/quats, colour, textures, materials, scene DSL (`defineAsset`, `group`, `part`, `at`, `place`), compiler, view presets, `quatLookAt` |
| `src/geometry.ts` | `box`, `cylinder`, `cone`, `sphere`, `torus`, `lathe`, `loft`, `tube`, `extrude`, `transformGeometry`, `mergeGeometries`, `flatFaces`, `flatGeometry`, `smoothNormals` |
| `src/formats.ts` | GLB/glTF writers + cameras + embedded PNG textures, OBJ/MTL, STL, PLY, readers, `bakeParts` |
| `src/texture-data.ts` | Generated base64 PNGs for the 5 procedural textures (byte-identical, avoids runtime texture generation; made from `texturePattern` + `encodePng`) |
| `src/diagnose.ts` | Gremlin catalogue (`TF001`–`TF045`), `runChecks`, `diagnoseAsset`, `inspectFile`, `buildReport`, snapshots + `compareSnapshots`, glTF structure validation |
| `src/render.ts` | Rasterizer, SSAO, mipmapped textures, preview modes, `views.png` tiles/compose, fixed cameras, sheets, labels, PNG encoder, ASCII |
| `src/font-atlas.ts` | Embedded Lato bitmap glyph atlas (OFL) for preview labels — no runtime fonts |
| `src/build.ts` | Recipe loader, `buildRecipe`/`buildAssetSpec`, parallel preview + `__views_tile` workers, manifest/report, `checkRecipe`, `renderCustomViews`, `viewsTotalSize` |
| `src/cli.ts` | CLI argument parser, command dispatch, help text, internal `__preview`/`__views_tile` workers |
| `src/mcp.ts` | MCP tool schemas + dispatcher, `tideforge_skill`/API reference, `installSkills` for Claude Code/Codex/OpenCode |
| `src/skills-data.ts` | Generated skill contents + metadata (`SKILLS`, `SKILL_NAMES`); never edit by hand |
| `src/templates.ts` | Starter recipe generators for prop/furniture/vehicle/building/character |
| `src/learn.ts` | Versioned lesson store, eval suite, approve/reject/revert, `lessonsPrompt` |
| `src/index.ts` | Public exports for recipes and library users |

## CLI commands (`src/cli.ts`)

| Command | Purpose |
| --- | --- |
| `tideforge new <name> [--template T] [--out DIR]` | Create starter recipe from `prop\|furniture\|vehicle\|building\|character` (default prop, dir `recipes/`) |
| `tideforge quick <recipe.ts> [--out DIR] [--against PATH] [--json] [-q]` | Check + GLB + fast 1K `views.png` + inspect; terse lines + `next:` hint |
| `tideforge build <recipe.ts...>` | Build asset(s); default GLB + manifest; `--preview` = `views.png`; `--format`, `--views-size`, `--ascii`, `--report`, `--against`, `--fast` |
| `tideforge view <recipe.ts>` | One angle/camera/mode PNG without a build (`--azimuth`, `--elevation`, `--fov`, `--size`, `--camera`, `--mode`, `--out`, `--fast`) |
| `tideforge check <recipe.ts...>` | Compile + validate without writing files |
| `tideforge inspect <file...>` | Diagnose `.glb .gltf .obj .stl .ply` (`--json`, `--ascii`) |
| `tideforge compare <before> <after>` | Diff two builds (dirs or manifests), exit 1 on regression |
| `tideforge mcp` | Start stdio MCP server |
| `tideforge skill [name] [--install [names...]]` | List / print / install the 8 skills (`--home DIR` for tests) |
| `tideforge learn <list\|add\|eval\|approve\|reject\|revert\|prompt>` | Gated lessons loop; approval is user-only |
| `tideforge --help \| --version` | Help / generator string |
| internal `__preview`, `__views_tile` | Preview worker entry points spawned by `build.ts` |

Exit codes: `0` ok · `1` asset/check/regression failure · `2` usage/IO error.

## Skills (8 focused skills + this blueprint)

Authored under `skills/<name>/SKILL.md`, embedded byte-identically in `src/skills-data.ts`,
installed to `~/.claude/skills/<name>/SKILL.md`, `~/.codex/skills/<name>/SKILL.md` and
`~/.config/opencode/skills/<name>/SKILL.md`.

| Skill | When to load |
| --- | --- |
| `tideforge` | Front door / router: fast path, hard rules, command sheet, skill map |
| `tideforge-reference` | Multi-image look-before-you-model ritual: fetch 3–6 images, view, reference block, simplify to 3–6 primitives, compare loop |
| `tideforge-recipe` | Recipe API one-pager + shape patterns + clean-geometry rules |
| `tideforge-materials` | Palette presets, roughness/metallic/texture/alpha rules |
| `tideforge-look` | Previews, `view` angles/modes, camera presets, reading `views.png`, stop rule |
| `tideforge-debug` | TFxxx cause/fix table, budget cuts, normals/winding/UV fixes, 3-strike rule |
| `tideforge-workflow` | Command loop, token discipline, finish checklist, report template |
| `tideforge-mcp` | MCP config snippets, tool map, call order |

## MCP tools (`src/mcp.ts`)

`tideforge_skill { name? }` · `tideforge_api {}` · `tideforge_build { recipe, out?, formats?, preview?, viewsSize?, ascii?, report?, fast?, against? }` · `tideforge_view { recipe, azimuth?, elevation?, fov?, size?, camera?, mode?, out?, fast? }` · `tideforge_check { recipe }` · `tideforge_inspect { file, ascii? }` · `tideforge_compare { before, after }` · `tideforge_lessons { action, rule? }`

## Invariants and contracts

- Recipe: single file, only `import ... from "tideforge"`, Y-up metres, front +Z, unique
  part/group names, deterministic output. No network/files/package imports.
- Recipe fields: `name`, `title?`, `description?`, `units?`, `background?`, `palette`, `budget?`,
  `views?`, `build()`. Budget code defaults: 40,000 tris / 2,000,000 bytes / 400 parts; templates
  set tighter explicit budgets. Reference block comment at the top of every recipe.
- Previews: bare `--preview` → `views.png` (2K four-angle 2×2; `--fast` 1K); `--preview all` adds
  `hero.png`, `sheet.png`, `diagnostics.png`; `view` writes `view_az<az>_el<el>.png` or
  `view_<camera>.png`; camera presets export as glTF `cameras` + `view_<name>` scene nodes.
- Outputs: `out/<name>/<name>.glb` + `manifest.json` default; `report.json` on `--report`;
  gitignored `out/` and `dist/`. Renders live in `out/`; reference images never enter the repo.
- Gremlins: stable `TF001`–`TF045` codes with `fix:` hints; errors block, warnings/info advise.
- Agent safety: no installs/downloads, no commits/pushes/publishes/deletes without explicit user
  approval; lessons approval is user-only; 3 failed attempts on one error → report BLOCKED.

## Tests and verification

- `node --test tests/*.test.ts` (requires Node >= 22.18; CI runs 22.18, 24, 26 + binary job).
- `tests/unit.test.ts` core/geometry/formats/diagnostics/render/camera/recipe unit tests.
- `tests/pipeline.test.ts` loader, formats round-trip, compare, gremlins, ASCII/diag, previews.
- `tests/agent.test.ts` skills + drift guards, templates/`new`, `quick`, CLI, MCP, learn gating.
- `tests/cpp/` + `tests/integration/` C++ GltfLoader compatibility harness.
- Tiny binary: `npm run binary` (`scripts/build-tiny.mjs`) → `dist/tideforge`; `npm run parity`
  (`scripts/parity-tiny.mjs`) checks Node ↔ tiny parity (byte-identical GLB/manifest/formats,
  pixel-identical previews, spawned workers, MCP, CLI, templates); `--gates` enforces the
  ≤20 MB size gate and check ≤1 s / build ≤2 s / view ≤5 s speed gates.
- CI binary matrix: Linux x64 + arm64 (static), macOS universal (arm64 + x86_64), Windows x64
  (MinGW-w64) — each builds with `scripts/build-tiny.mjs` and runs `scripts/parity-tiny.mjs`.
- `npm run binary:bun` (`scripts/build-binary.mjs`) keeps the legacy ~105 MB Bun build.
- Texture drift: `tests/pipeline.test.ts` fails if `src/texture-data.ts` differs from
  `texturePattern` + `encodePng` (regenerate with `npm run textures:sync`).
