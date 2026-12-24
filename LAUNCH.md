# Tideforge launch kit

## One-liner

**Tideforge — code in, 3D asset out.** Zero-dependency TypeScript recipes → validated GLB/glTF/OBJ/STL/PLY + 2K four-angle software previews + gremlin diagnostics + MCP server, in ~0.2s or as one ~3 MB binary.

## Elevator pitch

Most procedural 3D workflows need Blender + Python, a browser/GPU stack, or a heavy npm dependency tree. Tideforge is one small TypeScript codebase: write a self-contained recipe using primitives, lathes, lofts and tubes; get a game-ready GLB with PBR materials, embedded procedural textures and automatic UVs, plus a compact one-line summary of stats and actionable gremlins. Ask for eyes and the default preview renders one 2K image with four 1K angles (`views.png`); `view` renders any arbitrary angle or recipe camera preset, and `--preview all` adds a hero shot, a 6-view turnaround and a 2×2 diagnostic sheet (wireframe/normals/albedo/UVs) on the CPU. It is built so coding agents can use it cheaply: terse output, stable error codes with fixes, 8 focused skills (including a look-before-you-model reference ritual), `new` templates + a `quick` loop, a stdio MCP server, and a gated lessons loop where new rules must pass an eval and be approved by the user before activation.

## Why it has a real shot

- **Agent-native from the ground up**, not retrofitted: token-frugal outputs, MCP tools, installable skill, binary-ready recipe loader, approval-gated self-improvement.
- **Single binary** with zero runtime deps: drop `tideforge` anywhere and build TS recipes without Node/Python/Bun.
- **Quality loop closed**: diagnostics catch real geometry problems (`TF013` winding, `TF045` missing UVs, budgets), default `views.png` shows four angles in one 2K image, `view` renders any angle/camera preset, `--preview all` shows wireframe/normals/albedo/UVs, and `--against` catches regressions before they ship.
- **Actually general**: shipped proof is a 72-part sloop hull (C++ glTF loader verified), plus a garden bench and an emissive storm lantern in `examples/`. The [ROADMAP](ROADMAP.md) covers every field (props, furniture, vehicles, characters, architecture, environments) through cameras, animation, rigging and explorable spaces.
- **No install friction**: `node src/cli.ts build recipe.ts` works on Node 22.18+, no `npm install`.

Honest caveat: "number one on GitHub" cannot be guaranteed. This kit maximizes the odds with a clear niche (procedural 3D for coding agents + humans), a fast demo, and multiple distribution surfaces (HN, Reddit, MCP directories, awesome lists).

## Numbers to quote

- 0 runtime dependencies; ~8.3k hand-written lines of TypeScript (~10k with the embedded font atlas) across 11 source files.
- Sloop proof: 72 parts, 6,354 tris, 6,042 verts, 12 materials, 85 nodes, 316.8 KB GLB; default build ~0.16s (Node source) / ~0.4–0.6s wall (tiny binary).
- Tiny binary gates (clean `env -i`, dev laptop CPU-throttled at 800 MHz): sloop `check` 0.81s, build 0.59s, 256px fast `view` 4.07s; idle-clock measurements: check 0.4–0.7s, build 0.4s, view 3.4–4.4s.
- Previews render in parallel worker processes; default `--preview` is a 2K (2048×2048) four-angle `views.png`; single 1K `view` ~1.3s on Node source.
- Single binary: 3.06 MB static on Linux x64 (was 104.6 MB with Bun compile), built from vendored QuickJS 2025-09-13 + portable C host; 14-check Node ↔ tiny parity suite (byte-identical GLB/manifest/formats, pixel-identical previews, workers, MCP); CI builds Linux x64/arm64, macOS universal, Windows x64.
- Tests: 60 pass (core, geometry, formats, diagnostics, render, views/cameras, CLI, parallel previews, MCP, learn gating, texture drift).
- C++ GltfLoader integration: PASS on sloop GLB.

## 60-second demo script

```bash
# 1. One-line build + inspect (0.3s)
./dist/tideforge build examples/garden_bench.ts --ascii
./dist/tideforge inspect out/garden_bench/garden_bench.glb

# 2. Previews + full showcase for the sloop
./dist/tideforge build examples/lantern.ts --preview
# open out/lantern/views.png (2K, four angles)
./dist/tideforge view examples/lantern.ts --camera closeup   # recipe camera preset → view_closeup.png
./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report
# open out/sloop_hull/views.png, hero.png, sheet.png, diagnostics.png

# 3. Catch a regression
cp -r out/sloop_hull /tmp/prev
./dist/tideforge build recipes/sloop_hull.ts --against /tmp/prev

# 4. Agent surface
./dist/tideforge skill | head -30
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | ./dist/tideforge mcp

# 5. Gated lessons
./dist/tideforge learn add "Prefer bevels on boxes larger than 1 m"
./dist/tideforge learn eval && ./dist/tideforge learn approve L1
./dist/tideforge learn prompt
```

## Pre-launch checklist (done)

- [x] M2: consolidated 10 source files, 5 formats + readers, inspect/report/compare, preview modes + SSAO/env reflections/procedural textures, ASCII, diagnostic sheet.
- [x] M3: fast preview profile, deterministic builds, budget/health gremlins, performance measured.
- [x] M4: stdio MCP server, embedded + installable skill, gated lessons with eval + versioned history.
- [x] M5: single binary built and verified in a clean environment, 3 example recipes, tests, CI config, README, launch kit.
- [x] Phase A: default 2K four-angle `views.png` (parallel tile workers), `view` CLI for arbitrary angles/modes, recipe `views` camera presets exported as glTF cameras, MCP `tideforge_view`.
- [x] Phase A2: 8 focused skills + blueprint drift guards, multi-image reference ritual, `new` (5 templates), `quick` loop (check + GLB + fast 1K views + inspect), `tideforge_skill` MCP tool, 60 tests.
- [x] Phase F: tiny self-contained binary — 3.06 MB static Linux x64 (hard gate ≤20 MB, stretch ~10 MB) via embedded QuickJS + portable C host; Node ↔ tiny parity suite (14 checks, byte-identical GLB/manifest/formats, pixel-identical previews); CI matrix for Linux x64/arm64, macOS universal, Windows x64; `npm run binary:bun` keeps the legacy Bun build.

## User-gated steps (need Ulfat's explicit yes)

1. **Push** local commits (Phase A, Phase A2, Phase F tiny binary) to GitHub (`git push`) and confirm the CI matrix (tests + 4-platform binary parity) is green.
2. **npm publish**: package builds via `scripts/build-npm.mjs` (`npm pack` + tarball smoke verified); requires `npm login`/token first — do not publish without explicit go.
3. **GitHub Release v0.1.0**: tag + attach the 4 CI-built tiny binaries (Linux x64/arm64, macOS universal, Windows x64) after approval.
4. **Announce** on HN / Reddit / X / MCP directories.

## Launch posts (drafts)

**Show HN title:** Show HN: Tideforge – procedural 3D assets from TypeScript, zero deps, one binary

**Show HN body:**
I built Tideforge because I wanted coding agents (and myself) to make 3D props without dragging in Blender, Python, or a browser stack. A recipe is one self-contained TS file: primitives/lathes/lofts/tubes → GLB/glTF/OBJ/STL/PLY. Default output is one line of stats plus actionable diagnostics (winding, normals, budgets, missing UVs); when you ask for eyes it renders a default 2K image of four 1K angles (`views.png`), any arbitrary angle or recipe camera via `view` (exported as glTF cameras), and a hero, turnaround and wireframe/normals/albedo/UV diagnostics on demand. Agents get 8 focused skills — including a look-before-you-model ritual (fetch 3–6 real reference images, view them, reduce the object to simple primitives, compare renders back), `tideforge new` templates (prop/furniture/vehicle/building/character) and a one-command `tideforge quick` loop (check + GLB + fast 1K views + inspect, terse `next:` hint) — plus a stdio MCP server and a gated lessons loop. There is a ~3 MB single binary built on embedded QuickJS + a small native C host (no Node needed; Linux/macOS/Windows), or run the TS directly on Node 22.18+. Proof asset: a 72-part sloop hull verified with a C++ glTF loader. Source, benchmarks, roadmap and honest limits in the README — feedback welcome.

**Short post:**
Tideforge: code in, 3D asset out. Zero-dep TS recipes → GLB/glTF/OBJ/STL/PLY + 2K four-angle default previews + arbitrary view/camera `view` + gremlin fixes + 8 agent skills + `new`/`quick` loop + MCP server + single binary. Built for agents and humans. 72-part sloop in ~0.2s, ~3 MB single binary, 60 tests green. MIT.

**Reddit r/threejs / r/gamedev title:** Tideforge – open-source procedural 3D assets from TS recipes (no Blender/Python, MCP + single binary)

## Distribution

- Hacker News (Show HN), Reddit (r/threejs, r/gamedev, r/proceduralgeneration), X/Twitter with hero + diagnostics image, LinkedIn short post.
- MCP directories (e.g. awesome-mcp-servers, Smithery/Pulse listings) — submit `tideforge mcp` with tool list.
- Agent-skill directories / awesome-agent-skills; add `skills/tideforge/` (8 focused skills, front door `tideforge`).
- npm + GitHub releases with prebuilt tiny binaries from CI (`dist/tideforge` ~3 MB: Linux x64/arm64 static, macOS universal, Windows x64; build locally with `npm run binary`).
- Relevant awesome lists: procedural-generation, creative-coding, typescript-3d.

## Metrics to watch

- 7-day: GitHub stars, clones, HN upvotes/comments, npm downloads, MCP installs/issues.
- Qualitative: first external recipe PR, first external lesson approved, issues naming a gremlin code.
- Decision point at 2 weeks: prioritize viewer compatibility requests (more textures/materials, Draco), animation hierarchy support, or extra primitive helpers based on issues.

## Press assets

- `out/sloop_hull/views.png` (2K four-angle default preview), `hero.png`, `sheet.png`, `diagnostics.png` (regenerate with the full build command above); `docs/media/` also holds `views.png`, `turntable.gif` and the example gallery.
- `/tmp/opencode/tf-lantern/hero.png` and `/tmp/opencode/tf-bench/hero.png` are scratch; regenerate from `examples/` into `out/` before sharing.
