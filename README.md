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

Describe the asset; the AI does the rest. Pick one of two free paths.

### Path A — AI agent (Claude Code, Codex, OpenCode, or any agent with a terminal)

1. Open [`PROMPT.txt`](PROMPT.txt) and click **Copy raw file** (or copy the prompt below).
2. Replace the last line with your asset.
3. Paste it into your agent. It detects your OS, downloads the right binary, builds, renders and shows you the result.

<details>
<summary><b>Show the agent prompt</b></summary>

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

</details>

### Path B — Gemini, free (no agent, no install)

1. Download [`tideforge-linux-x64`](https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-x64) — the Linux binary that runs inside Gemini's sandbox.
2. Open a new Gemini chat (free tier) and upload the binary.
3. Copy [`GEMINI.txt`](GEMINI.txt) with **Copy raw file** (or copy the prompt below), replace the asset line and send.
4. Gemini makes 2 reference images → you pick A or B → it asks 5 quick questions → it returns the `.ts` recipe, the `.glb` model and 2048 px renders.

<details>
<summary><b>Show the Gemini prompt</b></summary>

```text
You are a senior 3D artist and technical artist. Build ONE photoreal, showcase-quality 3D asset for me with Tideforge — a zero-dependency procedural 3D builder that turns one TypeScript recipe into a textured GLB model plus CPU renders. Follow the three phases in order and do not skip ahead.

MY ASSET IDEA: <describe your asset here — one line is enough>

PHASE 1 — REFERENCE IMAGES (DO THIS FIRST)
Before any code, use your image generation tool to create exactly 2 reference images of my asset, labelled "Reference A" and "Reference B".
- Both must look like real photographs: realistic materials, true proportions, natural light, real wear and fine detail. NOT illustration, NOT cartoon, NOT low-poly art.
- A and B are two different takes on the same asset — e.g. A = the classic, iconic version; B = a more elaborate or dramatic version (different angle, materials or era).
Show both images, then STOP and ask exactly this:
"Which reference should I build — A, B, or a mix? (You can also tell me what to change.)"
Wait for my answer. Do not write any code yet.

PHASE 2 — 5 ASSET QUESTIONS
After I choose a reference, ask me these 5 questions in ONE short numbered list, each with a suggested default, then STOP and wait for my answers:
1. What is this asset for? (Unity / Unreal / Godot / Blender / web / portfolio / close-up hero render) — default: real-time hero game asset.
2. Style and finish? (era, clean vs weathered, anything to avoid) — default: exactly the chosen reference, photoreal.
3. Colors, materials and markings? (keep the reference palette or name colors; any logo, flag or text) — default: keep the reference palette and materials.
4. Detail and budget? (hero close-up detail vs real-time; aim up to ~100,000 triangles and ~340 parts) — default: as detailed as the quality bar allows inside Tideforge's budget.
5. Extras and hero angle? (specific props, base, surroundings or things to leave out; best camera angle) — default: rich believable supporting detail and a front three-quarter hero view.
If I reply "you decide" or "defaults", choose the defaults, state them in one line, and continue.

PHASE 3 — BUILD WITH TIDEFORGE
I uploaded the Tideforge binary to this chat (Linux x64, v0.4.0, ~3.7 MB; the file may be called `tideforge` or `tideforge-linux-x64`).
- Find it: `ls -la`, `ls /mnt/data`, `find / -maxdepth 4 -name "tideforge*" 2>/dev/null` — whichever works in your sandbox.
- `chmod +x ./tideforge` then `./tideforge --version` → it must print `tideforge 0.4.0`.
- If it is missing or will not run, try: `curl -L -o tideforge https://github.com/satoshiutano-svg/tideforge/releases/latest/download/tideforge-linux-x64 && chmod +x tideforge`.
- If neither works (no shell or no network): STOP, say so plainly, and output the complete .ts recipe plus the exact commands for me to run on my computer.

Then build:
1. Read the built-in guides first: `./tideforge skill tideforge` and `./tideforge skill tideforge-materials`. Follow them.
2. Write ONE complete recipe file `recipes/<name>.ts` for my asset: real-world metres, Y-up, front faces +Z, everything stands on y = 0; textured PBR materials (8–12 palette keys with maps, 256–512 px on hero materials); real bevels, seams, trim, fasteners, hinges, wear and the signature details of the chosen reference; merge repeated pieces (bolts, slats, ribs, posts) so the part count stays low; use the full budget (up to ~100,000 triangles, up to ~340 parts) — not a blockout, not a toy.
3. Loop `./tideforge quick recipes/<name>.ts` until it exits 0. It writes `out/<name>/views.png` — look at it, compare with the chosen reference, fix the biggest mismatch, then do one final realism/detail pass (maximum 3 fix passes).
4. Final high-quality build: `./tideforge build recipes/<name>.ts --preview all --views-size 2048 --hero-size 2048` (`--fast` is fine for intermediate checks only — never for the final build).
5. Verify with `./tideforge inspect out/<name>/<name>.glb` and report the real numbers.

DELIVERABLES — give me all of these:
1. `recipes/<name>.ts` — the complete recipe source, also shown in one fenced ts code block.
2. `out/<name>/<name>.glb` — the textured PBR model.
3. `out/<name>/views.png` — 2048 px four-angle preview sheet.
4. `out/<name>/hero.png` — 2048 px hero render.
5. `out/<name>/sheet.png` — labelled turnaround sheet (bonus).
Attach the files for download if your sandbox allows it; otherwise give the exact sandbox paths and paste the full .ts recipe.
Finish with: the final stats line (triangles, vertices, parts, materials, MB), 3 bullets on how the model matches the chosen reference, and 2 honest bullets on what still looks weaker than the reference.

QUALITY BAR (every point must be true)
- Photoreal, not toy-like: correct real-world proportions; layered construction (base/plinth → primary forms → secondary forms → trim → fasteners → props); nothing floating, nothing badly intersecting.
- Materials read right: stone, wood, cloth, leather and paint are rough and non-metallic; bare metal is metallic 0.80–0.95 with roughness 0.40–0.60; glass uses alpha; no bright white "bolts". Textures on every major surface.
- Rich detail inside the budget: use the allowed triangles and parts — bevels, seams, hinges, handles, ribs, panes, bolts, cables, props.
- Honest reporting: never claim a render or check passed unless you actually ran it and looked at the image.
```

</details>

Both paths end with the same deliverables: a recipe `.ts`, a textured `.glb`, `views.png` and `hero.png`.

---

## What you get

- **A production-ready model** — `.glb` by default, plus glTF, OBJ, STL and PLY on request, with PBR materials, UVs, tangents, embedded procedural textures/maps, optional baked maps, LODs and collision proxies.
- **Preview renders** — a 2K four-angle `views.png`, `hero.png`, a 6-view turnaround and a diagnostic sheet, all rendered on your CPU.
- **Errors that tell you the fix** — stable `TF001`–`TF079` codes with `fix:` hints, plus `inspect` and `compare` to catch regressions.

## Features

- **Fast workflow** — 8 built-in skills guide the AI; `tideforge new <template> <name> --quick` scaffolds a realistic recipe and builds it in one command.
- **Realistic by default** — textured PBR materials (16 procedural textures, albedo/normal/ORM maps 256–2048 px, 17 `materialPreset()` materials), GGX specular + studio environment + ACES, lighting presets `studio`/`sun`/`overcast`/`dramatic`, and skills that enforce bevels, secondary forms, fasteners and wear.
- **Characters & gear** — SDF-sculpted humanoid with FK/IK posing, tactical gear kits, an 18-bone rig with automatic skinning and looping `idle` / `aim` / `walk` clips.
- **Bake, LODs & collision** — `unwrapAtlas` + `bakeMaps` for high→low maps, `lodChain` and `collisionProxy`.
- **Reference-driven** — `tideforge refs "<subject>"` pulls 4 real photos into one 2K sheet to model from.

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

- Previews come from a CPU rasterizer with a fixed studio rig — a strong studio QA render, not an offline film render. Final photorealism also depends on the lighting/HDRI in Blender, Godot, three.js or another PBR engine.
- Textures are procedural and deterministic (16 kinds; `maps: { albedo, normal, orm }` at 256–2048 px) — photo texture files are not supported yet. `refs` fetches 4 JPEG/PNG photos into one 2048×2048 sheet.
- The tiny binary embeds QuickJS, so heavy renders are slower than Node; outputs match the Node source (byte-identical on Linux and Apple Silicon, tiny float tolerance on Windows and Intel macOS). Limits and details: [`docs/CLI.md#honest-limits`](docs/CLI.md#honest-limits).

## License

MIT © Ulfat Khan. Embedded preview font: Lato under the SIL Open Font License 1.1 (`licenses/Lato-OFL.txt`).
