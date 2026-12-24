---
name: tideforge-debug
description: Tideforge error and gremlin playbook: every TFxxx code with cause and fix, budget cutting, normals/winding/UV fixes, inspect/compare usage, and the 3-strike stop rule. Load when a build/check/inspect fails or shows a warning.
---

# Debugging Tideforge assets

Run `tideforge quick recipe.ts` (or `tideforge check recipe.ts --json`). Read the **first `err`
line** only, apply its `fix:`, rerun. Warnings do not block; errors do.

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
| TF045 | error | textured primitive without UVs | built-in geometry auto-UVs; remove the texture from custom/external geometry |

## Budget cuts (cheapest first)

1. `mergeGeometries` static same-material parts → 1 part (fixes TF022, lowers bytes).
2. Lower segments: cylinder 20→12, sphere 24×16→16×10, torus 24×8→16×6, lathe 24→16.
3. Remove hidden/inner parts (backs of doors, inside of closed boxes, duplicated wheels).
4. Reduce bevel boxes (bevel adds faces) or use unbeveled boxes under 20 cm.
5. Only then raise the budget — never set a budget so high it hides real bloat.
- Budget is explicit per recipe (`budget: { triangles, bytes, parts, maxDimension? }`). Code default is 40,000 tris / 2,000,000 bytes / 400 parts.

## Winding & normals

- Prefer built-in geometry (box/cylinder/lathe/loft/etc.) — normals and winding are correct.
- Custom faces: `flatFaces(faces, center)` orients outward when `center` is inside the solid; check order is CCW from outside.
- Don't use negative scale in transforms (mirrors geometry and flips winding). Mirror by rebuilding or rotating instead.
- TF013 warning: usually harmless on tiny custom geometry; fix if it shows in `normals`/`wireframe` mode or the engine culls it.

## Inspect & compare

- `tideforge inspect out/<name>/<name>.glb` → stats, bounds, materials, top parts, gremlins. Works on glb/gltf/obj/stl/ply.
- `tideforge inspect file --json --ascii` only when you need the ASCII grid or specific fields (parse, don't paste).
- `tideforge compare oldDir newDir` → deltas (bytes, tris, parts, bounds, added/removed parts) and checks. Exit 1 on newly failing checks.
- `tideforge build recipe.ts --out new --against old` compares within the build; exit 1 on regression.
- Structural glTF errors (TF014–TF018) mean the file is corrupt — rebuild with `--format glb`; if it persists, report it as a Tideforge bug.

## 3-strike rule

If the same error survives 3 fix attempts: STOP. Report the exact command, the TF code/detail, what you tried, and the full stderr/stack with `TIDEFORGE_DEBUG=1` on the command. Do not keep guessing or rewrite unrelated parts.
