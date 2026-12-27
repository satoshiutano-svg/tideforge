<div align="center">

# Tideforge

### Code in, realistic 3D asset out.

A zero-dependency TypeScript procedural 3D asset builder for humans and AI agents.
One self-contained recipe → realistic, textured **GLB** (plus glTF, OBJ, STL, PLY) with PBR materials, CPU-rendered previews, actionable diagnostics and regression checks — no browser, no GPU, no Python, no `npm install`.

<p align="center">
  <a href="https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-x64"><img src="https://img.shields.io/badge/Download-Linux_x64-2ea44f?style=for-the-badge" alt="Download Tideforge for Linux x64"></a>
  <a href="https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-arm64"><img src="https://img.shields.io/badge/Download-Linux_arm64-2ea44f?style=for-the-badge" alt="Download Tideforge for Linux arm64"></a>
  <a href="https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-macos-universal"><img src="https://img.shields.io/badge/Download-macOS_universal-111111?style=for-the-badge" alt="Download Tideforge for macOS (Intel + Apple Silicon)"></a>
  <a href="https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-windows-x64.exe"><img src="https://img.shields.io/badge/Download-Windows_x64-0078d4?style=for-the-badge" alt="Download Tideforge for Windows x64"></a>
</p>
<p align="center"><sub>Direct downloads from the latest release · standalone binaries, no Node needed · <a href="https://github.com/satoshiutano-svg/tideforge/releases/latest/download/SHA256SUMS">SHA256SUMS</a></sub></p>

[![CI](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml/badge.svg)](https://github.com/satoshiutano-svg/tideforge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >= 22.18](https://img.shields.io/badge/node-%3E%3D22.18-5fa04e.svg)](package.json)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
![Single binary](https://img.shields.io/badge/single_binary-~3_MB-blueviolet.svg)

<p align="center">
  <img src="docs/media/m1-abrams.gif" width="520" alt="360° turntable of the M1 Abrams tank built from one TypeScript recipe">
  <br><sub>M1 Abrams tank from <code>recipes/m1_abrams.ts</code> — 72-frame turntable (5° per frame, ~9.4 s per turn), built and rendered by Tideforge's own CPU renderer.</sub>
</p>

</div>

<p align="center">
  <img src="docs/media/grand-castle.png" width="300" alt="Grand medieval royal castle render with keep, curtain walls, towers and drawbridge">
  &nbsp;&nbsp;
  <img src="docs/media/cafe-racer.png" width="300" alt="Café racer motorcycle render">
  <br><sub>Grand medieval royal castle <code>recipes/grand_castle.ts</code> &nbsp;·&nbsp; Café racer <code>recipes/cafe_racer.ts</code></sub>
</p>

<p align="center">
  <img src="docs/media/f22-raptor.png" width="300" alt="F-22 Raptor fighter jet render">
  &nbsp;&nbsp;
  <img src="docs/media/lighthouse.png" width="300" alt="Red-and-white harbour lighthouse on a stone caisson render">
  <br><sub>F-22 Raptor <code>recipes/f22_raptor.ts</code> &nbsp;·&nbsp; Harbour lighthouse <code>recipes/lighthouse.ts</code> — all five are in <a href="docs/GALLERY.md">docs/GALLERY.md</a></sub>
</p>

---

## Start here — no coding needed

You describe the asset. Your AI agent does the rest, using Tideforge's 8 built-in skills.

1. **Copy the prompt below** — click the copy icon on the block, or open [`PROMPT.txt`](PROMPT.txt) and click **Copy raw file**.
2. **Replace the last line** with what you want.
3. **Paste it into your agent** (Claude Code, Codex, OpenCode, or any agent that can run commands).

```text
Set up Tideforge (procedural 3D asset builder) from https://github.com/satoshiutano-svg/tideforge and use it to build a realistic, production-quality 3D asset for me.

Build a convincing, textured PBR model with realistic proportions, bevels, layered detail and textures on every major surface by default — not a flat-colored toy, bare blockout or generic ship.

1. Detect my OS and CPU, then download the matching standalone Tideforge binary with curl from one of these direct links: https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-x64 (Linux x86_64), https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-arm64 (Linux arm64), https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-macos-universal (macOS Intel or Apple Silicon), https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-windows-x64.exe (Windows x64). Save it as `tideforge` (macOS/Linux) or `tideforge.exe` (Windows) in a workspace folder — no Node, Bun, npm or Python needed. On macOS/Linux run `chmod +x tideforge`, then run every command from that folder as `./tideforge`. On Windows run `.\tideforge.exe` instead.
   If no release download works, fall back to `git clone https://github.com/satoshiutano-svg/tideforge.git && cd tideforge` and use `node src/cli.ts` everywhere instead of `./tideforge` (needs Node >= 22.18; do not run npm install).
2. Read the first skill with `./tideforge skill tideforge` — that one skill covers the whole fast path (scaffold, API, QA, fixes) to build a realistic, finished asset. Load other skills with `./tideforge skill <name>` only when needed.
3. Before modeling, follow the tideforge-reference ritual: run `./tideforge refs "<my subject>"` to pull 4 real reference photos into one labeled 2K contact sheet (`refs.png`; binary uses system curl; or use your own image tools), view that one image, and note materials, textures, wear, seams and signature details. If the 4 photos are weak, rerun with `--again` for a fresh batch. Write the REFERENCE block comment at the top of the recipe. If images are unavailable, write the block from knowledge with `assumed: true` and continue.
4. Start from a realistic template with `./tideforge new <template> <name> --quick` (templates: lantern, bench, crate, house) or write `recipes/<name>.ts` from the starter recipe in the `tideforge` skill: textured PBR materials (wood, metal, fabric, stone, brick, concrete, rust, leather, paint, skin, nylon, ripstop, denim, rubber, camo), bevels, secondary forms, fasteners, trim and wear. Then loop `./tideforge quick recipes/<name>.ts` until it exits 0. Open `out/<name>/views.png`, compare with the reference photos, and fix the biggest mismatch (max 3 blockout passes). Finish with one realism/detail pass so the result reads as a real object, not a toy; rerun `quick`.
5. Show me `out/<name>/views.png`, report the final stats line, and honestly say what still differs from the references. Never commit `out/` or `dist/`.

My asset: <describe your asset here>
```

Works for any user on any OS: the agent detects your system and grabs the right direct binary, or you can click a download button above. No runtime to install — the standalone binary needs nothing on your computer (system `curl` only for reference image downloads). Prefer source? Clone the repo and run `node src/cli.ts` with Node ≥ 22.18 — no `npm install` ever needed.

## Realistic by default

- **Fast workflow** — one skill covers the fast path, `tideforge new <template> <name> --quick` scaffolds a realistic textured recipe and builds it in one command, and `quick` returns stats + preview + next hint in 3 lines.
- **Textures on every major surface** — 16 tileable procedural textures: `wood`, `metal`, `fabric`, `stone`, `brick`, `concrete`, `rust`, `leather`, `paint`, `skin`, `nylon`, `ripstop`, `denim`, `rubber`, `camo`, plus `checker` for UV checks. Materials can opt into generated albedo, normal and ORM PBR maps (`maps: { albedo, normal, orm }`, 256–2048 px). `materialPreset("camo" | "steel" | ...)` returns a ready PBR material (17 raw-character/gear presets); flat color is reserved for glass, emissive, rubber and tiny parts.
- **PBR values that read correctly** — GGX specular with Smith visibility, energy-conserving diffuse, analytic studio environment reflections and ACES tone mapping; real metals stay metallic (0.85–0.95), wood/stone/fabric/leather stay dielectric, roughness matches the material instead of everything looking like shiny plastic. Preview lighting presets: `studio`, `sun`, `overcast`, `dramatic` (`--lighting`, `--exposure`).
- **Characters, outfits & gear** — SDF-sculpted humanoid base with FK/IK posing, body-offset garments with folds, reusable tactical gear kits (vest, belt, helmet, pack, rifle, knee pads, boots), 17 PBR `materialPreset()` materials, and an 18-bone humanoid rig with automatic skinning plus looping `idle` / `aim` / `walk` glTF animation clips.
- **Bake, LODs & collision** — `unwrapAtlas` + `bakeMaps` bake high→low albedo/normal/ORM maps into material `baked` maps; `lodChain` and `collisionProxy` add simplified LODs and convex hull/box/sphere/capsule collision proxies that stay in the GLB but are skipped in previews.
- **Detail beyond blockout** — the built-in skills enforce bevels, secondary forms, seams, trim, fasteners, wear and one realism/detail pass before an asset is called finished.
- **Reference-driven** — agents fetch 4 real photos as one numbered 2K `refs.png` sheet (rerun with `--again` for a fresh batch), then match silhouette, proportions, materials, palette and signature details back to `views.png`.

## What you get

- **A production-ready model** — `.glb` by default, plus glTF, OBJ, STL and PLY on request, with PBR materials, authored UVs and tangents, embedded procedural textures/maps, optional baked maps, glTF skins + animations, LOD meshes and collision proxies.
- **Preview renders** — a 2K four-angle `views.png`, a hero shot, a 6-view turnaround and a diagnostic sheet, all rendered on your CPU.
- **Errors that tell you the fix** — stable `TF001`–`TF079` codes with a `fix:` hint, plus `inspect` and `compare` to catch regressions.

## For developers

Grab a prebuilt binary from [Releases](https://github.com/satoshiutano-svg/tideforge/releases) (Linux x64/arm64, macOS universal, Windows x64 + `SHA256SUMS`) — no runtime needed:

```bash
# Linux x64 example; use the matching asset for your OS
curl -LO https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-x64
chmod +x tideforge-linux-x64 && ./tideforge-linux-x64 quick examples/lantern.ts
```

Or clone and run from source with Node ≥ 22.18 (zero dependencies, no build step):

```bash
git clone https://github.com/satoshiutano-svg/tideforge.git
cd tideforge
node src/cli.ts quick examples/lantern.ts       # check + GLB + 1K views.png + inspect
node src/cli.ts new crate wooden_chest --quick   # scaffold + build in one command
node src/cli.ts skill --install                 # 8 skills for Claude Code / Codex / OpenCode
node src/cli.ts mcp                             # stdio MCP server (9 tools)
npm run audit:workflow                          # workflow token/time/quality budget check
npm run binary                                  # → dist/tideforge (~3 MB, no Node needed)
```

- Full command, binary, MCP and skills reference: [`docs/CLI.md`](docs/CLI.md)
- Recipe API, materials, realism guidelines and budgets: [`docs/API.md`](docs/API.md)
- More renders (M1 Abrams turntable, grand castle, café racer, F-22 Raptor, lighthouse): [`docs/GALLERY.md`](docs/GALLERY.md)

## Good to know

- Previews come from a CPU rasterizer with a fixed studio rig — a strong studio QA render, not an offline film render. Final photorealism depends on recipe detail and the lighting/HDRI in Blender, Godot, three.js or another PBR engine.
- Textures are procedural and deterministic. The legacy `texture` field embeds a 128 px greyscale albedo PNG; `maps: { albedo?, normal?, orm?, normalScale? }` generates PBR albedo, OpenGL +Y-up normal and ORM (occlusion/roughness/metallic) maps on authored UVs. Sixteen kinds are built in; recipes cannot upload photo textures yet.
- v0.4.0 adds auto-UV unwrap + high→low map baking, LOD chains and collision proxies, a humanoid rig with automatic skinning and looping `idle` / `aim` / `walk` glTF clips, and SDF-sculpted character, garment and tactical gear kits. Still missing: morph targets, external photo texture files and explorable environments. `refs` pulls 4 JPEG/PNG photos into one numbered 2048×2048 `refs.png` sheet (skipping WebP/AVIF/GIF) and `--again` fetches a fresh batch.
- The tiny binary embeds QuickJS, so heavy renders are slower than Node; outputs match Node source (byte-identical on Linux and Apple Silicon, tiny float tolerance on Windows and Intel macOS). Its `refs` command uses system `curl` (the source checkout uses built-in `fetch`). All details in [`docs/CLI.md`](docs/CLI.md#honest-limits).

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`).
