# Tideforge launch kit

## One-liner

**Tideforge — code in, 3D asset out.** Zero-dependency TypeScript recipes → validated GLB/glTF/OBJ/STL/PLY + software previews + gremlin diagnostics + MCP server, in ~0.2s or as one 104 MB binary.

## Elevator pitch

Most procedural 3D workflows need Blender + Python, a browser/GPU stack, or a heavy npm dependency tree. Tideforge is one small TypeScript codebase: write a self-contained recipe using primitives, lathes, lofts and tubes; get a game-ready GLB with PBR materials, embedded procedural textures and automatic UVs, plus a compact one-line summary of stats and actionable gremlins. Ask for eyes and it renders a hero shot, a 6-view turnaround sheet and a 2×2 diagnostic sheet (wireframe/normals/albedo/UVs) on the CPU. It is built so coding agents can use it cheaply: terse output, stable error codes with fixes, a 62-line skill, a stdio MCP server, and a gated lessons loop where new rules must pass an eval and be approved by the user before activation.

## Why it has a real shot

- **Agent-native from the ground up**, not retrofitted: token-frugal outputs, MCP tools, installable skill, binary-ready recipe loader, approval-gated self-improvement.
- **Single binary** with zero runtime deps: drop `tideforge` anywhere and build TS recipes without Node/Python/Bun.
- **Quality loop closed**: diagnostics catch real geometry problems (`TF013` winding, `TF045` missing UVs, budgets), previews show wireframe/normals/albedo/UVs, and `--against` catches regressions before they ship.
- **Actually general**: shipped proof is a 72-part sloop hull (C++ glTF loader verified), plus a garden bench and an emissive storm lantern in `examples/`.
- **No install friction**: `node src/cli.ts build recipe.ts` works on Node 22.18+, no `npm install`.

Honest caveat: "number one on GitHub" cannot be guaranteed. This kit maximizes the odds with a clear niche (procedural 3D for coding agents + humans), a fast demo, and multiple distribution surfaces (HN, Reddit, MCP directories, awesome lists).

## Numbers to quote

- 0 runtime dependencies; ~7.1k lines of TypeScript across 10 source files.
- Sloop proof: 72 parts, 6,354 tris, 6,042 verts, 12 materials, 85 nodes, 308 KB GLB; default build ~0.15s (0.21s incl. binary startup); full formats + hero/sheet/diag + report ~3.5s wall (parallel previews).
- Fast previews (`--preview all --fast`): ~2.1s wall.
- Single binary: 104.3 MB, builds in ~0.6s with Bun 1.4, verified with Node hidden from `PATH`.
- Tests: 49 pass in ~7s (core, geometry, formats, diagnostics, render, CLI, parallel previews, MCP, learn gating).
- C++ GltfLoader integration: PASS on sloop GLB.

## 60-second demo script

```bash
# 1. One-line build + inspect (0.3s)
./dist/tideforge build examples/garden_bench.ts --ascii
./dist/tideforge inspect out/garden_bench/garden_bench.glb

# 2. Full showcase for the sloop
./dist/tideforge build recipes/sloop_hull.ts --format all --preview all --report
# open out/sloop_hull/hero.png, sheet.png, diagnostics.png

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

## User-gated steps (need Ulfat's explicit yes)

1. **Commit** the repo (`git add -A && git commit -m "Initial Tideforge release"`). Repo currently has no commits.
2. **GitHub**: create `tideforge` repo and push.
3. **npm**: `tideforge` name was checked free (404) earlier; publishing requires editing `package.json` (`"private": false`, add `files`, `repository`, `homepage`, maybe `main`/`exports`), then `npm publish --access public`. Keep `private: true` until publishing is approved.
4. **Announce** on HN / Reddit / X / MCP directories.

## Launch posts (drafts)

**Show HN title:** Show HN: Tideforge – procedural 3D assets from TypeScript, zero deps, one binary

**Show HN body:**
I built Tideforge because I wanted coding agents (and myself) to make 3D props without dragging in Blender, Python, or a browser stack. A recipe is one self-contained TS file: primitives/lathes/lofts/tubes → GLB/glTF/OBJ/STL/PLY. Default output is one line of stats plus actionable diagnostics (winding, normals, budgets, missing UVs); previews are opt-in software renders (hero, turnaround sheet, wireframe/normals/albedo/UV diagnostics). It also ships a stdio MCP server, a compact skill for Claude Code/Codex/OpenCode, and a gated lessons loop. There is a 104 MB single binary built with Bun compile (no Node needed), or run the TS directly on Node 22.18+. Proof asset: a 72-part sloop hull verified with a C++ glTF loader. Source, benchmarks and honest limits in the README — feedback welcome.

**Short post:**
Tideforge: code in, 3D asset out. Zero-dep TS recipes → GLB/glTF/OBJ/STL/PLY + software previews + gremlin fixes + MCP server + single binary. Built for agents and humans. 72-part sloop in ~0.2s, 49 tests green. MIT.

**Reddit r/threejs / r/gamedev title:** Tideforge – open-source procedural 3D assets from TS recipes (no Blender/Python, MCP + single binary)

## Distribution

- Hacker News (Show HN), Reddit (r/threejs, r/gamedev, r/proceduralgeneration), X/Twitter with hero + diagnostics image, LinkedIn short post.
- MCP directories (e.g. awesome-mcp-servers, Smithery/Pulse listings) — submit `tideforge mcp` with tool list.
- Agent-skill directories / awesome-agent-skills; add `skills/tideforge/SKILL.md`.
- npm + GitHub releases with prebuilt binaries (`dist/tideforge` Linux x64; note size 104 MB and macOS/Windows build instructions via `scripts/build-binary.mjs`).
- Relevant awesome lists: procedural-generation, creative-coding, typescript-3d.

## Metrics to watch

- 7-day: GitHub stars, clones, HN upvotes/comments, npm downloads, MCP installs/issues.
- Qualitative: first external recipe PR, first external lesson approved, issues naming a gremlin code.
- Decision point at 2 weeks: prioritize viewer compatibility requests (more textures/materials, Draco), animation hierarchy support, or extra primitive helpers based on issues.

## Press assets

- `out/sloop_hull/hero.png`, `sheet.png`, `diagnostics.png` (regenerate with the full build command above).
- `/tmp/opencode/tf-lantern/hero.png` and `/tmp/opencode/tf-bench/hero.png` are scratch; regenerate from `examples/` into `out/` before sharing.
