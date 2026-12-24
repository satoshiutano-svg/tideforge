---
name: tideforge
description: Build any procedural 3D asset (prop, furniture, vehicle, character, building, environment) from a self-contained TypeScript recipe to GLB/OBJ/STL/PLY with previews and diagnostics. Load this first for any Tideforge 3D task; it routes to 7 focused skills.
---

# Tideforge — front door

One self-contained TS recipe → game-ready GLB (+ glTF/OBJ/STL/PLY) + CPU previews + fixes.
Binary `tideforge` (repo: `./dist/tideforge`; source: `node src/cli.ts`).
Docs: `README.md` · `docs/CLI.md` · `docs/API.md`.

## Fast path (follow it, don't improvise)

1. **Look before you model** → load `tideforge-reference`. Fetch 3–6 real web images, view them all, write the reference block, choose 3–6 simple primitives.
2. **Start from a template** → `tideforge new <name> --template prop|furniture|vehicle|building|character` (default prop) writes `recipes/<name>.ts`.
3. **Fill the recipe** with `tideforge-recipe` (API + shape patterns) and `tideforge-materials` (color/roughness presets).
4. **Loop** with `tideforge quick recipes/<name>.ts` = check + GLB + fast 1K `views.png` + inspect. Fix every `err TFxxx … | fix: …` line and run again.
5. **Compare** `out/<name>/views.png` with the reference images; fix the biggest mismatch first (`tideforge-look`). Use `tideforge view` for close-ups, other angles or diagnostic modes.
6. **Finish** with the `tideforge-workflow` checklist; before changing an approved asset use `--against` regression.

## Hard rules

- One recipe file; the only import allowed is `from "tideforge"`. No packages, no files, no network.
- Y-up, metres, front = +Z. Part/group names unique. Put the reference block in a top comment.
- Fix errors before judging renders. Never dump `manifest.json`, `report.json`, GLB or base64 into context.
- Same error 3 times → stop and report the exact command + stderr as BLOCKED.
- Never commit, push, publish or delete user files unless the user explicitly says yes.
- Reference images live in `/tmp/tideforge-refs/<name>/` only and are never committed.
- Exit codes: 0 ok · 1 asset/check/regression failure · 2 usage/IO error.

## Commands

- `tideforge new <name> [--template T] [--out DIR]` → starter recipe
- `tideforge quick <recipe.ts> [--out DIR] [--against PATH] [--json] [-q]` → check + build + 1K views + inspect
- `tideforge build <recipe.ts...> [--preview] [--preview all] [--format all] [--report] [--ascii] [--against PATH]`
- `tideforge view <recipe.ts> [--azimuth LIST] [--elevation N] [--size N] [--camera NAME] [--mode MODE]`
- `tideforge check <recipe.ts>` · `tideforge inspect <file>` · `tideforge compare <before> <after>`
- `tideforge skill [name]` · `tideforge skill --install` · `tideforge mcp` · `tideforge learn ...`
- If MCP is available: `tideforge_skill { name }` returns any skill; other tools are in `tideforge-mcp`.

## Skill map — load only what the step needs

| Skill | Load when |
| --- | --- |
| `tideforge-reference` | Before modeling any real object: fetch + view 3–6 web images, reduce to simple shapes, compare loop |
| `tideforge-recipe` | Writing/editing the recipe: API, geometry signatures, shape patterns, clean-geometry rules |
| `tideforge-materials` | Choosing colors/roughness/metallic/textures; PBR palette presets |
| `tideforge-look` | Reading `views.png`, picking `view` angles/modes, recipe camera presets, stop rule |
| `tideforge-debug` | Any error/gremlin `TFxxx`, budget fixes, `inspect`/`compare` problems |
| `tideforge-workflow` | Exact command loop, token discipline, finish checklist and report template |
| `tideforge-mcp` | Setting up or calling Tideforge over MCP |

Skills are embedded in the CLI (`src/skills-data.ts`) — run `npm run skills:sync` after editing any file in `skills/`.
