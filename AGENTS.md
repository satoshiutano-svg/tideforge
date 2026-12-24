# AGENTS.md — Tideforge

Use Tideforge to build procedural 3D assets from self-contained TypeScript recipes. Do not install anything: the tool is here.

- Binary (no Node needed): `./dist/tideforge` (build with `npm run binary` if missing; ~3 MB QuickJS tiny binary)
- From source: `node src/cli.ts` (Node >= 22.18)
- Agent skills (8 focused files): `skills/<name>/SKILL.md`; front door `skills/tideforge/SKILL.md`.
  `./dist/tideforge skill` lists them, `tideforge skill <name>` prints one, `tideforge skill --install` copies all 8 into Claude Code / Codex / OpenCode.
- System blueprint: `BLUEPRINT.md` (update it, the affected skill and `ROADMAP.md` in the same change as code; run `npm run skills:sync` after editing any skill).
- MCP server: `./dist/tideforge mcp` (tools: skill, api, build, view, check, inspect, compare, lessons)

## Fast loop (keep output small)

```bash
./dist/tideforge skill tideforge-reference               # look-before-you-model ritual: fetch + view 3-6 real images first
./dist/tideforge new my_asset --template prop            # starter recipe: prop|furniture|vehicle|building|character
./dist/tideforge quick recipes/my_asset.ts               # check + GLB + fast 1K views.png + inspect, terse + next: hint
./dist/tideforge view my_recipe.ts --camera hero --size 512 --fast   # one angle/camera when you need a closer look
./dist/tideforge build my_recipe.ts --format all --preview all --report   # only when all formats/images are needed
./dist/tideforge build my_recipe.ts --against prev_dir --out new_dir      # regression check before changing approved assets
```

Output is terse on purpose: `ok name Nt Nv KB Ns → path`, warnings as `warn TFxxx … | fix: …`. `quick` prints 3 lines (`ok`, `out`, `next`) and exits 1 with gremlin lines + `next: fix TFxxx …` when checks fail. Do not print full `manifest.json` or `report.json`; read the fields you need. Exit codes: 0 ok, 1 failure/regression, 2 usage.

## Recipe rules

- One file; only `import { ... } from "tideforge"`; `export default defineAsset({ name, palette, build })`.
- Y-up, meters; names must be unique across all groups/parts. Put the reference block comment at the top.
- Helpers: `box({size,bevel?})`, `cylinder`, `cone`, `sphere`, `torus`, `lathe`, `loft`, `tube`, `extrude`, `mergeGeometries`, `transformGeometry`, `flatFaces`, `smoothNormals`; nodes `group`, `part`, `at`, `place`.
- Materials: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`; `texture` is one of `wood|metal|fabric|stone|checker`.
- Code default budget: 40,000 tris / 2,000,000 GLB bytes / 400 parts. Set an explicit tighter `budget` in every recipe (templates use 6–12k tris) and keep assets purposeful.
- Fix every `err` gremlin before rendering previews; use `fix:` hints and stable codes (`TF003` container, `TF010` normals, `TF011` degenerate, `TF013` winding, `TF020–023` budgets, `TF030–032` scale, `TF045` texture without UVs).
- Reference images live in `/tmp/opencode/refs/<name>/` only; never commit them.

## Work rules

- Put new recipes in `recipes/` or `examples/`; outputs go to `out/` (gitignored).
- Never commit, push, publish, or delete user files unless the user explicitly says yes.
- Verify with `node --test tests/*.test.ts` after changing `src/`; tests enforce skill/blueprint drift.
- Lessons loop is gated: `learn add` → `learn eval` → **user** runs `learn approve <id>`; never promote on your own.
