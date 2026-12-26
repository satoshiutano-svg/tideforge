---
name: tideforge-debug
description: Debugging playbook: common recipe mistakes first, TFxxx gremlin codes (incl. rig/skin TF070–079), runtime errors (SDF, bake, rig, LOD), budget cuts, normals/inspect/compare and the 3-strike stop rule. Load when a build/check/inspect fails or warns.
---

# Debugging Tideforge assets

Run `./tideforge quick recipes/<name>.ts` (or `./tideforge check recipes/<name>.ts --json`). Read the **first `err` line** only, apply its `fix:`, rerun. Warnings don't block; errors do.

## Common recipe mistakes (check these first)

- `SyntaxError`/unexpected token → missing quote/bracket/comma near the reported line; `X is not defined` → add `X` to `import { ... } from "tideforge"`.
- `Unknown material`/white part → third `part(...)` arg must be a palette key string; property ignored → `pos`/`rot`/`scale` (radians), not `position`/`rotation`.
- Duplicate names → unique across the whole scene; `export default defineAsset({...})` missing or `build` not returning an array → keep both (`build: () => [group("root", [...])]`).
- Open/inside-out lathe/loft → profile bottom-to-top, `r >= 0`, end `r = 0` or `cap: true`; loft sections equal point counts.
- Everything black/inside-out → remove negative `scale`; prefer built-ins. Rig/skin: `{ skin: true }` (5th `part` arg) needs top-level `rig` (`TF071`); bake `low` needs `unwrapAtlas` UVs.

## Gremlin codes → cause → fix

| Code | Sev | Cause → fix |
| --- | --- | --- |
| TF001/002 | error | NaN/Infinity, no triangles → fix zero-length divides; add a `part(...)` |
| TF003 | error | broken GLB/glTF container → rebuild; don't hand-edit outputs |
| TF010/011/012 | error | non-unit normals / zero-area tri / bad index → avoid negative or non-uniform scale; remove repeats; use helpers |
| TF013 | warn | winding vs normals → reverse face order or normals; built-ins fine |
| TF014–016/018 | error | malformed accessors/structure/nodes/materials → rebuild; don't hand-edit glTF |
| TF020/021 | error | triangle / GLB byte budget → lower segments, merge or cut parts, or raise `budget.triangles`/`bytes` |
| TF022/023 | error | part / max-dimension budget → `mergeGeometries` same-material parts, scale down, or raise that budget |
| TF030/031/032 | warn | tiny (<1 cm) / flat / huge (>500 m) → check metres and scale |
| TF040/041/042/044 | warn/info | missing normals / no materials / unused key / duplicate name → recompute normals; assign, use or rename palette keys |
| TF043 | info | alpha material → expected for glass; prefer opaque when sorting not needed |
| TF045 | error | textured geometry has no UVs → built-ins auto-UV; `ensureGeometryUv`/`unwrapAtlas` |
| TF046/047 | error | bad UV values/count or tangents → regenerate UVs; `computeTangents(g)` |
| TF048 | error | texture budget (`mapSize`/count) → lower `mapSize`, reuse kinds, raise `budget.textureBytes`/`textureCount` |
| TF070 | error | bad rig → unique bone names, valid parents (no cycles), finite pos/rot |
| TF071 | error | skin without rig → add top-level `rig` or drop `{ skin: true }` |
| TF072 | error | malformed glTF skin → valid joints/inverseBindMatrices/node.skin; build with `humanoidRig` |
| TF073/074 | error | bad JOINTS_0/WEIGHTS_0 → joint index < joint count; 4 non-negative weights summing to 1; `{ skin: true }` does it |
| TF075/076 | warn | >4 influences / unused bone → keep top 4 weights; skin the bone or remove it |
| TF077 | error | bad anchor → unique non-empty name, finite transform |
| TF078 | error | skinned mesh missing weights → `{ skin: true }` on that part or drop its skin |
| TF079 | error | bad `rig.pose` → `{ boneName: [rx, ry, rz] }`, finite radians, existing bones |

## Runtime errors (no TF code)

- `sdfMesh`: `resolution` ≥ 8, bounds enclose the shape, radii > grid cell, lower `k`. `humanoidBase`: resolutions 8–220, valid pose keys, finite triples. `garmentShell`/kits need `BASE.body` and landmarks from the same base; offsets/thickness > 0.
- `unwrapAtlas`: size 64–4096 power of two, non-empty triangles, raise size if charts don't fit. `bakeMaps`: `size` 256/512/1024/2048, `padding` 0–32, `cage`/`aoDistance` > 0, `aoSamples` 0–64, `low` needs UVs; `high` > ~15k tris = slow. `lodChain`: ratios in (0,1); `collisionProxy`: hull/box/sphere/capsule; `humanoidRig(landmarks)`; `humanoidClip`: idle/aim/walk, duration > 0, amplitude ≥ 0.

## Budget cuts (cheapest first)

1. `mergeGeometries` static same-material parts → 1 part (fixes TF022, lowers bytes).
2. Lower segments (cyl 20→12, sphere 24×16→16×10, torus 24×8→16×6, lathe 24→16); remove hidden/inner parts; drop bevels under 20 cm.
3. Only then raise `budget` — never so high it hides bloat. Budget: `{ triangles, bytes, parts, maxDimension? }`; defaults 40,000 tris / 2,000,000 bytes / 400 parts.

## Winding, normals, inspect, compare

- Built-ins have correct normals/winding. Custom faces: `flatFaces(faces, center)` with `center` inside the solid. `./tideforge inspect out/<name>/<name>.glb` → stats, bounds, materials, top parts, gremlins (glb/gltf/obj/stl/ply).
- `./tideforge compare oldDir newDir` or `build --out new --against old` → deltas + checks, exit 1 on newly failing checks. TF014–TF018 = corrupt glTF: rebuild `--format glb`; if it persists, report a Tideforge bug.

## 3-strike rule

Same error survives 3 fix attempts: STOP. Report the exact command, TF code/detail, what you tried, and stderr with `TIDEFORGE_DEBUG=1`. Don't keep guessing or rewrite unrelated parts.
