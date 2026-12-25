---
name: tideforge-debug
description: Tideforge debugging playbook: common recipe mistakes first, every TFxxx gremlin code with cause and fix, budget cutting, normals/winding/UV fixes, inspect/compare and the 3-strike stop rule. Load when a build/check/inspect fails or warns.
---

# Debugging Tideforge assets

Run `./tideforge quick recipes/<name>.ts` (or `./tideforge check recipes/<name>.ts --json`).
Read the **first `err` line** only, apply its `fix:`, rerun. Warnings do not block; errors do.

## Common recipe mistakes (check these first)

- `SyntaxError` / unexpected token → missing quote, bracket or comma near the reported line in `recipes/<name>.ts`.
- `X is not defined` → add `X` to the `import { ... } from "tideforge"` line (only Tideforge exports exist).
- `Unknown material` or empty/white part → the third argument of `part(...)` must be a key in `palette` (a string).
- Property ignored → transforms use `pos` / `rot` / `scale` (not `position` / `rotation`); `rot` is radians.
- Duplicate name error → part and group names must be unique across the whole scene.
- Open/inside-out lathe or loft errors → lathe profile bottom-to-top, `r >= 0`, ends at `r = 0` or `cap: true`; loft sections need equal point counts.
- `export default defineAsset({...})` missing → keep the default export; `build` must return an array (`build: () => [group("root", [...])]`).
- Everything black / inside-out → remove negative `scale`; prefer built-in primitives.

## Gremlin codes → cause → fix

| Code | Severity | Cause | Fix |
| --- | --- | --- | --- |
| TF001 | error | NaN/Infinity in geometry | no zero-length normalize/divide; regenerate with built-in helpers |
| TF002 | error | no triangles | add at least one `part(...)` with geometry |
| TF003 | error | broken GLB/glTF container | rebuild; don't hand-edit outputs |
| TF010 | error | non-unit normals | avoid negative/non-uniform scale on custom geometry; use `transformGeometry` / `flatFaces` |
| TF011 | error | zero-area triangle | remove duplicate/collinear points; check bevel, radii, loft sections |
| TF012 | error | index out of range | rebuild custom indices; use helpers |
| TF013 | warn | winding disagrees with normals | reverse triangle order or normals for custom faces; built-ins are fine |
| TF014/015/016/018 | error | malformed accessors / structure / nodes / materials | rebuild; inspect the file; don't hand-edit glTF |
| TF020 | error | triangle budget | lower segments, drop hidden/merged parts, simplify bevels, or raise `budget.triangles` |
| TF021 | error | GLB byte budget | cut triangles/textures or raise `budget.bytes` |
| TF022 | error | part budget | `mergeGeometries` same-material static parts → 1 part, or raise `budget.parts` |
| TF023 | error | max dimension | scale parts down or raise `budget.maxDimension` |
| TF030 | warn | asset < 1 cm | check metres; recipes use metres |
| TF031 | warn | one dimension ~0 | thicken flat geometry |
| TF032 | warn | asset > 500 m | check units/scale |
| TF040 | warn | geometry missing normals | recompute with `flatFaces`/`smoothNormals` |
| TF041 | info | no materials | assign palette keys in `part(...)` |
| TF042 | warn | unused palette key | use it on a part or remove it |
| TF043 | info | alpha material | expected for glass; prefer opaque if sorting not needed |
| TF044 | warn | duplicate material names | rename keys |
| TF045/TF046 | error | UVs missing / invalid | built-ins auto-UV; fix UVs (`uvBox`/`uvTransform`) |
| TF047/TF048 | error | bad tangents / texture budget | `computeTangents(g)`; lower mapSize or raise budget |

## Budget cuts (cheapest first)

1. `mergeGeometries` static same-material parts → 1 part (fixes TF022, lowers bytes).
2. Lower segments: cylinder 20→12, sphere 24×16→16×10, torus 24×8→16×6, lathe 24→16.
3. Remove hidden/inner parts (backs of doors, inside of closed boxes, duplicated wheels).
4. Reduce bevel boxes (bevel adds faces) or skip bevel under 20 cm.
5. Only then raise the budget — never set a budget so high it hides real bloat.
Budget is explicit per recipe (`budget: { triangles, bytes, parts, maxDimension? }`); code default is 40,000 tris / 2,000,000 bytes / 400 parts.

## Winding, normals, inspect, compare

- Prefer built-in geometry — normals and winding are correct. Custom faces: `flatFaces(faces, center)` with `center` inside the solid.
- `./tideforge inspect out/<name>/<name>.glb` → stats, bounds, materials, top parts, gremlins (works on glb/gltf/obj/stl/ply).
- `./tideforge compare oldDir newDir` or `build --out new --against old` → deltas + checks; exit 1 on newly failing checks.
- Structural glTF errors (TF014–TF018) mean the file is corrupt — rebuild with `--format glb`; if it persists, report a Tideforge bug.

## 3-strike rule

If the same error survives 3 fix attempts: STOP. Report the exact command, TF code/detail, what you tried, and stderr with `TIDEFORGE_DEBUG=1`. Do not keep guessing or rewrite unrelated parts.
