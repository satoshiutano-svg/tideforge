# Tideforge roadmap

Tideforge is a **general-purpose procedural 3D asset builder**: one self-contained TypeScript
recipe → validated GLB / glTF / OBJ / STL / PLY + software previews + gremlin diagnostics,
with zero runtime dependencies and an agent-first CLI, MCP server and skill.

This plan keeps Tideforge useful for **every field an asset can belong to** — props, furniture,
vehicles, characters and creatures, architecture, and environments — instead of optimizing for
one genre, one sample asset, or one art style.

## Product contract (applies to every asset field, every phase)

1. **One recipe, one build.** A recipe imports only from `"tideforge"`, builds deterministically,
   and produces a valid asset without Blender, Python, a browser or a GPU.
2. **Standard output.** Every export is spec-shaped glTF 2.0 (cameras, animations, skins and
   extensions declared properly), plus OBJ/STL/PLY where the format fits.
3. **Previews are tests.** Eyes are cheap: one default image shows the whole asset from four
   angles, and any single angle or recipe camera can be rendered on demand without a full build.
4. **Errors teach.** Structural checks return stable `TFxxx` codes with a concrete `fix:` hint;
   budgets and hygiene checks scale to any asset type.
5. **Fields are documented.** Every option has one canonical name, type, default and meaning in
   the README/API reference, the compact skill and the MCP tool schema.
6. **Agent-native surfaces.** Terse stdout, `--json`, a stdio MCP server, an installable skill
   and a gated lessons loop stay in sync with the recipe API.

## Current release (v0.1.0)

Static, game-ready geometry and materials for any subject, plus a full validation and preview
toolchain: five geometry formats, PBR materials with procedural textures, five-format `inspect`,
`compare`, `check`, gated lessons, the single binary, 4-angle default preview (`views.png`),
arbitrary-angle `view` command and recipe camera presets exported as glTF cameras.

## Phase A — Eyes for every asset

Status: **done** — committed `40d2613` (push/CI pending).

Goal: a fast, standardized default preview for **any** asset, and on-demand arbitrary cameras.

- `tideforge build recipe.ts --preview` (or bare `--preview`) → `views.png`: one **2K
  (2048×2048)** image with four evenly spaced 1K orbit renders in a 2×2 grid, tiny corner
  labels. `--views-size N` overrides; `--fast` halves to 1024×1024 (4×512 tiles).
- `--preview all` includes `views.png` first, then `hero.png`, `sheet.png`, `diagnostics.png`.
- Parallel tile rendering: four hidden `__views_tile` workers write raw RGBA; the parent
  composes and encodes the PNG. `TIDEFORGE_SERIAL_PREVIEWS=1` forces the serial path.
- `tideforge view recipe.ts [--azimuth LIST] [--elevation N] [--fov N] [--size N] [--mode
  beauty|wireframe|normals|albedo|uv|clay] [--no-ground] [--fast] [--out DIR] [--json]` renders
  one PNG per angle (`view_az<az>_el<el>.png`) without writing a GLB.
- Recipe camera presets:
  ```ts
  views: {
    hero: { eye: [1.0, 0.8, 1.3], target: [0, 0.4, 0], fov: 30 },
  }
  ```
  Compiled to `CompiledAsset.views`, rendered by `tideforge view --camera NAME`
  (`view_<name>.png`), listed in `manifest.json` (`views` + `files.views`), and exported as
  glTF `cameras` + scene nodes named `view_<name>` (validated by `inspect`).
- MCP: `tideforge_build` preview parsing includes `views`; new `tideforge_view` tool.
- Tests: 4-angle sheet dimensions/labels, glTF cameras, camera validation errors, fixed-camera
  render, `view` CLI angles/modes/presets, bare `--preview`.

## Phase A2 — Agent acceleration: focused skills, reference ritual, `new`/`quick` (this change)

Status: **in progress** — implemented in this repo change; push/CI pending.

Goal: an agent loads one short skill, looks at real reference images, runs two or three
commands, and gets an asset that matches the subject — without thinking twice or burning tokens.

- **8 focused skills** under `skills/<name>/SKILL.md`, embedded byte-identically in the binary
  via generated `src/skills-data.ts` (`scripts/sync-skills.mjs`):
  `tideforge` (front door/router), `tideforge-reference` (multi-image look-before-you-model
  ritual), `tideforge-recipe` (API + shape patterns), `tideforge-look` (preview/camera loop),
  `tideforge-materials` (PBR palette presets), `tideforge-debug` (TF codes → fixes),
  `tideforge-workflow` (command loop + token discipline), `tideforge-mcp` (config + tool map).
- **Reference ritual** (`tideforge-reference`): fetch **3–6 real web images** (front 3/4, side,
  top/detail), view every image, write an 8-line reference block (silhouette, size in metres,
  shapes, palette, signature details, skip list), reduce the subject to 3–6 primitives that
  make ~90% of the silhouette, then blockout → `quick` → compare `views.png` against the
  references → fix the biggest mismatch (≤3 passes). References live in `/tmp/opencode/refs/`
  only and never get committed; if web/images are unavailable, state assumptions and continue.
- **Skill CLI + MCP**: `tideforge skill` lists the 8 skills, `tideforge skill <name>` prints one,
  `tideforge skill --install [names...]` installs into Claude Code, Codex and OpenCode;
  MCP gains `tideforge_skill { name? }`.
- **`tideforge new <name> [--template prop|furniture|vehicle|building|character] [--out DIR]`**
  creates a working starter recipe with reference block comment, palette, budget, `views`
  presets and editable blockout; templates are tested to pass `check`.
- **`tideforge quick <recipe.ts> [--out DIR] [--against PATH] [--json] [-q]`**: compile/check +
  GLB + fast 1K four-angle `views.png` + inspect in one command, 2–3 terse lines plus a
  `next:` hint naming the first fix or next step; supports regression diff via `--against`.
- Docs, tests and binary rebuilt in the same change.

## Phase B — Things that move: kinematic animation for any asset

Goal: any asset can have moving parts — doors, drawers, wheels, rotors, lids, hinges, robotic
arms, vehicle suspension — without needing a full character rig.

- Recipe API: `animations` on `defineAsset` with named tracks (`clip`), duration, loop mode,
  and keyframes on node paths: `translation`, `rotation` (quaternion or Euler degrees), `scale`,
  visibility optional; interpolation `linear | step | smooth`.
- Motion helpers that expand to keyframes: `hinge(node, axis, fromDeg, toDeg)`, `slide(node,
  axis, distance)`, `spin(node, axis, turns, { loop })`, `orbit(node, center, axis, degrees)`.
- Export: glTF `animations` (channels + samplers with barycentric-free linear keys), manifest
  summary (`animations: [{ name, duration, loop, channels }]`), `inspect` reports clips and
  checks channel targets exist.
- Eyes: `tideforge build --preview all` adds `anim.png` (filmstrip of N time samples);
  `view --pose <clip>@<time>` and `view --pose <t>` renders a posed frame; ASCII stays at t=0.
- Gremlins: missing target node, non-finite key times, decreasing times, zero-length clip,
  quaternion not normalized, clip exceeding requested `--pose` range.
- Applies to every field: furniture (drawers), vehicles (wheels/steering), props (chests,
  lanterns swinging), architecture (doors, gates), machines.

## Phase C — Things that bend: skeletons, skinning and sockets for characters & creatures

Goal: stylized humanoid and creature assets with bones, skinning and posed previews — built
from the same geometry primitives, with no external rigging tool.

- Recipe API: `skeleton({ joints: [...] })` (root, parent, pivot, optional limits), `skin(part,
  joint | weightsFn)` with automatic distance/segment weights and per-vertex override;
  `bindPose`; helpers `humanoidRig(height)` and generic `creatureRig` presets are *examples*,
  not requirements.
- Sockets/markers: `socket(name, joint, offset)` exported as glTF nodes for attaching weapons,
  hats, tools or vehicle seats; accessible to other recipes via manifest sockets list.
- Animation: reuse Phase B tracks on joints; skinning exported as glTF `skins` with
  `JOINTS_0`/`WEIGHTS_0` (4 influences, normalized), nodes for joints, and skinned meshes.
- Eyes: `view --pose` and `view --clip NAME --time T`; `sheet --pose` variant; rig diagnostic
  overlay (bones/joints) as a `--mode rig` option.
- Checks: unweighted vertices, weights not summing to 1, >4 influences per vertex, joint
  cycle/duplicate names, zero-length bone, binding bounds drift.
- Validated by `inspect` on GLB/glTF (skins + joints reachable, inverse bind matrices,
  animation targets) and the Khronos glTF Validator in CI once Phase E lands.

## Phase D — Things you can walk into: architectures and explorable environments

Goal: interior and exterior spaces assembled from primitives — rooms, corridors, buildings,
hulls, decks, platforms — with explicit walkable/explorable structure.

- Recipe API: `room`, `wall`, `floor`, `ceiling`, `door`, `window`, `ladder`, `stairs`,
  `ramp`, `railing`, `anchor`/`spawn`, `portal`; compose via groups and transforms.
- Spatial metadata: `explore` block outputs `explore.json` (spawn points, cameras, portals with
  destinations, anchors, walkable surfaces, clearances) and glTF extras on nodes; optional
  `views.interior_*` camera presets.
- Preview: `--preview explore` renders a top-down plan, an eye-level interior shot per room
  and a contact sheet of portals; `view --camera interior_hall` works like any preset.
- Gremlins: doorway clearance below required height/width, missing portal destination, spawn
  outside bounds or below floor, overlapping walk volumes, unreachable room, steep stair
  rise/run, floating props.
- Environments can contain animated doors (Phase B) and rigged occupants (Phase C); assembly
  of props/furniture/vehicles from other recipes into one scene is part of this phase.

## Phase E — Field-ready: documentation, validation, ecosystem and v0.2.0

- **Field reference**: every `defineAsset` / material / geometry / transform / animation /
  skeleton / explore option documented with type, default and example in README, `tideforge
  api`, the 8 skills in `skills/<name>/SKILL.md` and MCP schemas — generated/checked for drift
  in tests.
- **Gallery across fields**: one verified recipe each for a prop, furniture piece, vehicle,
  rigged character, architecture interior and explorable environment, with previews in
  `docs/media/` and one `docs/` showcase page.
- **Validation in CI**: Khronos glTF Validator (or a vendored equivalent check) on exported
  GLB/glTF fixtures for static, animated, skinned and explorable samples, alongside existing
  tests on Node 22/24/26 and the binary job.
- **Release**: bump to v0.2.0, update `--version`/manifests, publish to npm (after user login)
  and create the GitHub Release with the single binary attached (only with explicit approval).
- **Honest limits** section updated to match what shipped.

## Phase F — Tiny single binary: ≤20 MB hard gate, stretch ~10 MB

Status: **shipped locally (v0.1.0) — CI validates all four targets after push.** `dist/tideforge`
is 3.06 MB static Linux x64 (was 104.6 MB); see Outcome below.

Goal: the same CLI and behavior in one self-contained `dist/tideforge` of **≤20 MB** (stretch
~10 MB) with no Node or Bun needed.

- **Why not Bun**: measured Bun binary is 109.6 MB raw and 39.4 MB xz-compressed; stripping does
  not help because the runtime itself is the payload. Bun cannot reach the gate.
- **Route**: replace the Bun runtime with a tiny embedded **QuickJS** engine + small native C
  shims (~2–6 MB expected) + the bundled JS core (~0.5 MB). Same commands: build/view/check/
  inspect/compare/mcp/skill/new/quick/learn, external `.ts` recipes, glTF/PNG output.
- **Step 0 spike (GO/NO-GO)**: compile QuickJS + minimal shims and run `--version`, `check`,
  `build` (GLB) and a `view` render. Gates: binary ≤20 MB, `check` ≤1 s, default sloop GLB
  build ≤2 s, 256 px fast beauty `view` ≤5 s (previews may use parallel child workers). If the
  spike misses the size gate or speed is unacceptable, stop and report before rewriting.
- **Shims + TS**: `fs`, `path`, `os`, process/console/performance, `crypto` sha256, `zlib`
  deflate for PNG, `child_process` spawn for preview/view workers, and a small TS type-stripper
  for the recipe subset (interfaces, annotations, generics, `import type`, `as`). Unsupported
  syntax fails with a clear error; Node source mode stays for development.
- **Parity**: Node/Bun ↔ tiny binary parity suite (stats, gremlins, GLB structure, all formats,
  previews, `view`, `quick`, `new`, `skill`, `mcp`), clean-env verification with Node hidden,
  CI binary job on the tiny artifact.
- **Tradeoff**: a JS interpreter is slower than Bun's JIT; previews spawn parallel workers to
  compensate. If preview speed is too slow, optimize hot render loops or report numbers before
  shipping.

**Outcome (Phase F):**

- Binary `dist/tideforge` = **3.06 MB** static Linux x64 (spike: 1.84 MB dynamic) from
  `scripts/build-tiny.mjs`: Bun bundles `src/cli.ts` once, embedded with `native/prelude.js` as a
  C byte array; QuickJS 2025-09-13 vendored in `native/quickjs/` (MIT); portable `native/host.c`
  covers POSIX + Win32 (fs, sha256, zlib, spawn, stdin pump, event loop); `spawn` re-executes the
  binary for parallel preview/tile workers; `readline` drives MCP stdio.
- Parity: `scripts/parity-tiny.mjs` — 14/14 PASS in a clean env (`PATH=/usr/bin:/bin`, temp
  `HOME`, no Node): GLB/glTF/OBJ/STL/PLY + manifest byte-identical to Node for sloop + lantern
  (prelude mirrors V8 `Math.hypot` and `toLocaleString("en-US")`), previews (views/hero/sheet/
  diagnostics) pixel-identical, parallel workers == serial, `view`, 5 `new` templates, `skill`,
  `inspect`, `compare`, `learn`, MCP stdio, error path.
- Speed gates: check 0.81 s / build 0.59 s / view (256 fast) 4.07 s on a CPU-throttled laptop
  (800 MHz); idle-clock measurements 0.4–0.7 s / 0.4 s / 3.4–4.4 s — all inside 1/2/5 s gates.
- Perf fix: procedural texture PNGs are pre-generated in `src/texture-data.ts` (base64, 128×128,
  zlib 9) with `scripts/sync-textures.mjs` + a drift test; removes ~1.5 s of runtime texture
  generation/zlib from QuickJS and keeps Node/Bun/tiny GLBs byte-identical.
- CI: binary matrix builds and parity-tests Linux x64 (static), Linux arm64 (static), macOS
  universal (arm64 + x86_64), Windows x64 (MinGW-w64 gcc + zlib). macOS/Windows builds are only
  proven once CI runs; `npm run binary:bun` keeps the legacy Bun build.

## Field coverage matrix

| Field | Examples | A: views | B: kinematic | C: rig/skin | D: explorable |
| --- | --- | --- | --- | --- | --- |
| Props | lantern, crate, chest, tool | four-angle sheet | chest lid, crank, dial | held prop sockets | placed in rooms |
| Furniture | bench, table, cabinet | turntable sheet | drawers, doors, folding chairs | chair/table anchors | room layouts |
| Vehicles | sloop hull, car, cart | four-angle sheet | wheels, steering, sails, suspension | seats + driver rig | hangar/garage scenes |
| Characters / creatures | humanoid, robot, quadruped | four-angle sheet | joints via tracks (pending C) | Phase C | spawn/portals |
| Architecture | house, tower, corridor | views + interior cameras | doors, gates, elevators | occupant spawn | Phase D |
| Environments | harbor, street, cave | views + plan view | ambient movers | optional creatures | Phase D |

## Non-goals (for now)

- Real-time PBR image-based rendering or film-quality images; previews are a CPU rasterizer
  for validation and presentation.
- Arbitrary external image uploads in recipes (procedural textures only).
- High-poly sculpting, cloth/fluid simulation, physics baking, LOD generation and Draco/KTX2.
- Hosted services or a visual node editor.

## Acceptance gates for each phase

- `node --test tests/*.test.ts` green on Node 22.18, 24 and 26.
- New public API has both positive and rejection tests; errors are coded gremlins where
  applicable.
- README, skill, MCP schemas and API reference updated in the same change.
- Sloop proof build and example recipes still pass `check`/`inspect`; binary smoke test clean.
- Timings measured and recorded; docs only claim what was verified.
