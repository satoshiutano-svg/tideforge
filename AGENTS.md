# AGENTS.md — Tideforge

Use Tideforge to build procedural 3D assets from self-contained TypeScript recipes. Do not install anything: the tool is here.

- Binary (no Node needed): `./dist/tideforge` (build with `node scripts/build-binary.mjs` if missing)
- From source: `node src/cli.ts` (Node >= 22.18)
- Full agent skill: `skills/tideforge/SKILL.md` or `./dist/tideforge skill`
- MCP server: `./dist/tideforge mcp` (tools: build, check, inspect, compare, api, lessons)

## Fast loop (keep output small)

```bash
./dist/tideforge check my_recipe.ts               # write nothing
./dist/tideforge build my_recipe.ts --ascii       # GLB + manifest + one-line stats + ASCII
./dist/tideforge inspect out/<name>/<name>.glb    # stats, bounds, gremlins with fixes
./dist/tideforge build my_recipe.ts --format all --preview all --report   # only when images are needed
./dist/tideforge build my_recipe.ts --against prev_dir --out new_dir      # regression check
```

Output is terse on purpose: `ok name Nt Nv KB Ns → path`, warnings as `warn TFxxx … | fix: …`. Do not print full `manifest.json` or `report.json`; read the fields you need. Exit codes: 0 ok, 1 failure/regression, 2 usage.

## Recipe rules

- One file; only `import { ... } from "tideforge"`; `export default defineAsset({ name, palette, build })`.
- Y-up, meters; names must be unique across all groups/parts.
- Helpers: `box({size,bevel?})`, `cylinder`, `cone`, `sphere`, `torus`, `lathe`, `loft`, `tube`, `extrude`, `mergeGeometries`, `transformGeometry`, `flatFaces`, `smoothNormals`; nodes `group`, `part`, `at`, `place`.
- Materials: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`; `texture` is one of `wood|metal|fabric|stone|checker`.
- Default budget: 12,000 tris / 400,000 GLB bytes / 120 parts. Keep assets purposeful and under budget unless told otherwise.
- Fix every `err` gremlin before rendering previews; use `fix:` hints and stable codes (`TF003` container, `TF010` normals, `TF011` degenerate, `TF013` winding, `TF020–023` budgets, `TF030–032` scale, `TF045` texture without UVs).

## Work rules

- Put new recipes in `recipes/` or `examples/`; outputs go to `out/` (gitignored).
- Never commit, push, publish, or delete user files unless the user explicitly says yes.
- Verify with `node --test tests/*.test.ts` after changing `src/`.
- Lessons loop is gated: `learn add` → `learn eval` → **user** runs `learn approve <id>`; never promote on your own.
