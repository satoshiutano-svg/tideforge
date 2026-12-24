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

<img src="docs/media/turntable.gif" width="420" alt="360° turntable of the 72-part sloop hull built from one TypeScript recipe">

<sub>The 72-part sloop hull from `recipes/sloop_hull.ts`, built and rendered by Tideforge's own CPU renderer.</sub>

</div>

<p align="center">
  <img src="docs/media/bench.png" width="300" alt="Garden bench render from examples/garden_bench.ts">
  &nbsp;&nbsp;
  <img src="docs/media/car.png" width="300" alt="Orange wedge supercar render from examples/lambo_gt.ts">
  <br><sub>Garden bench <code>examples/garden_bench.ts</code> &nbsp;·&nbsp; Wedge supercar <code>examples/lambo_gt.ts</code></sub>
</p>

---

## Start here — no coding needed

You describe the asset. Your AI agent does the rest, using Tideforge's 8 built-in skills.

1. **Copy the prompt below** — click the copy icon on the block, or open [`PROMPT.txt`](PROMPT.txt) and click **Copy raw file**.
2. **Replace the last line** with what you want.
3. **Paste it into your agent** (Claude Code, Codex, OpenCode, or any agent that can run commands).

```text
Set up Tideforge (procedural 3D asset builder) from https://github.com/satoshiutano-svg/tideforge and use it for my 3D asset.

1. Clone the repo into a workspace folder: git clone https://github.com/satoshiutano-svg/tideforge.git && cd tideforge
   Do not run npm install. Run the CLI as `node src/cli.ts` (needs Node >= 22.18; if Node is missing or older, stop and tell me how to install it).
   Only if I ask for the single binary: `npm run binary` (needs Bun and a C compiler) and use ./dist/tideforge instead.
2. Read skills/tideforge/SKILL.md first — that one skill is enough to build a clean asset. Load other skills from skills/<name>/SKILL.md or `node src/cli.ts skill <name>` only when needed.
3. Before modeling, follow the tideforge-reference ritual: download 3-6 real reference images with `node scripts/fetch-refs.mjs "<my subject>"` (or your own image tools), view them all, write the REFERENCE block comment at the top of the recipe. If images are unavailable, write the block from knowledge with `assumed: true` and continue.
4. Write `recipes/<name>.ts` from the skeleton in skills/tideforge/SKILL.md (minimal recipe in skills/tideforge-recipe/SKILL.md; palettes in skills/tideforge-materials/SKILL.md), then loop `node src/cli.ts quick recipes/<name>.ts` until it exits 0. Open out/<name>/views.png, compare with the references, fix the biggest mismatch (max 3 passes).
5. Show me out/<name>/views.png, report the final stats line, and honestly say what still differs from the references. Never commit out/ or dist/.

My asset: <describe your asset here>
```

Node ≥ 22.18 is the only requirement on your computer. Tideforge installs nothing (`npm install` is never needed).

## What you get

- **A game-ready model** — `.glb` by default, plus glTF, OBJ, STL and PLY on request, with PBR materials, embedded procedural textures and automatic UVs.
- **Preview renders** — a 2K four-angle `views.png`, a hero shot, a 6-view turnaround and a diagnostic sheet, all rendered on your CPU.
- **Errors that tell you the fix** — stable `TF001`–`TF045` codes with a `fix:` hint, plus `inspect` and `compare` to catch regressions.

## For developers

Clone and run directly with Node ≥ 22.18 (zero dependencies, no build step):

```bash
git clone https://github.com/satoshiutano-svg/tideforge.git
cd tideforge
node src/cli.ts quick examples/lantern.ts       # check + GLB + 1K views.png + inspect
node src/cli.ts skill --install                 # 8 skills for Claude Code / Codex / OpenCode
node src/cli.ts mcp                             # stdio MCP server (8 tools)
npm run binary                                  # → dist/tideforge (~3 MB, no Node needed)
```

- Full command, binary, MCP and skills reference: [`docs/CLI.md`](docs/CLI.md)
- Recipe API, materials, views and budgets: [`docs/API.md`](docs/API.md)
- More renders (sloop sheets, storm lantern): [`docs/GALLERY.md`](docs/GALLERY.md)

## Good to know

- Previews come from a CPU rasterizer with a fixed studio rig — great for checking and presenting an asset, not for offline film rendering.
- v0.1.0 is static geometry and materials: no keyframe animation, rigging or explorable environments yet.
- The tiny binary embeds QuickJS, so heavy renders are slower than Node; outputs match Node source (byte-identical on Linux/macOS, tiny float tolerance on Windows). All details in [`docs/CLI.md`](docs/CLI.md#honest-limits).

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`).
