---
name: tideforge
description: Start here for any Tideforge 3D asset: scaffold or write a realistic textured PBR recipe, build GLB + previews, check, fix and report — props, characters, gear, baked maps, LODs/collision, rigs. Helpers optional.
---

# Tideforge — fast path, one skill

One TypeScript recipe → realistic textured PBR GLB (+ glTF/OBJ/STL/PLY) + previews.
**Bar: convincing and textured — a flat toy or bare blockout fails.** This skill alone covers normal tasks.

Run next to `./tideforge` (Windows `tideforge.exe`; source clone: `node src/cli.ts` replaces `./tideforge`).
World rules: **Y-up, metres, front +Z, feet on y = 0**.

## Fast path (1 skill, ~5 tool calls)

1. **Scaffold or edit** — `./tideforge new` lists templates; `./tideforge new crate wooden_chest` writes a textured, budgeted `recipes/wooden_chest.ts` (`// REFERENCE ...`); `--quick` also builds. Characters/gear → **Hero pipeline**.
2. **Make it real** — swap template parts for real forms, proportions, details. With images/network: `./tideforge refs "<subject>"` → 4 photos on one 2K `refs.png`; view once, write `// REFERENCE ...` at the top (`tideforge-reference`; weak → `--again`). Offline → `assumed: true`.
3. **Build + validate** — `./tideforge quick recipes/<name>.ts` → 3 lines (`ok …`, outputs, `next: …`), writes `out/<name>/<name>.glb` + fast 1024² 2×2 `out/<name>/views.png`; on `err TFxxx | fix: …` apply only the **first** fix, rerun. Warnings never block.
4. **Look and iterate** — open `views.png` once per pass; fix the **biggest** of the 7 questions, rerun `quick`, view again. Max 3 blockout passes, then **one realism/detail pass** (textures, secondary forms, seams, trim, fasteners, wear) + `quick`. One unclear angle: `./tideforge view recipes/<name>.ts --camera closeup --size 512 --fast`.
5. **Report in 4 lines** — built · stats from `ok` · reference match + honest gap · next step.

Helpers (optional): `tideforge-recipe` (menus/SDF/hero/bake/rig) · `tideforge-materials` (palettes/PBR) · `tideforge-look` (QA) · `tideforge-debug` (TFxxx) · `tideforge-workflow` (`--against`/finish) · `tideforge-mcp` · `tideforge-reference` (photos).

## 7-question visual QA (open views.png once)

1. **Silhouette** matches reference / object?
2. **Proportions** — W : H : D and big parts right?
3. **Ground** — feet at `y = 0`; nothing floating, sunk or cut off?
4. **Materials & textures** — every major surface textured, reads as wood/metal/stone/brick/fabric/leather/paint, not plastic?
5. **PBR values & colors** — metals metallic + sharp highlights, rough matte, 3–5 main colors match?
6. **Recognizable in one second** — signature feature present?
7. **Realism/detail** — real object, not toy: secondary forms, seams, trim, fasteners, wear, no clutter?

Heroes: face reads, hands/boots plausible, garments no clipping, pose grounded, bakes clean. Fix the **biggest** mismatch only → `quick`; state gaps honestly.

## Starter recipe (complete, compiles clean)

```ts
import { defineAsset, group, part, box } from "tideforge";

export default defineAsset({
  name: "my_asset",
  units: "meters",
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    iron: { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
    brass: { color: "#c39445", roughness: 0.3, metallic: 0.92, texture: "metal" },
  },
  budget: { triangles: 30000, bytes: 1_200_000, parts: 150 },
  build: () => [
    group("root", [
      part("body", box({ size: [0.8, 0.7, 0.8], bevel: 0.025 }), "oak", { pos: [0, 0.35, 0] }),
      part("band", box({ size: [0.82, 0.07, 0.82], bevel: 0.01 }), "iron", { pos: [0, 0.22, 0] }),
      part("latch", box({ size: [0.11, 0.09, 0.035], bevel: 0.008 }), "brass", { pos: [0, 0.5, 0.42] }),
    ]),
  ],
});
```

## Primitive chooser

| Shape you see | Use |
| --- | --- |
| crate, wall, panel | `box({ size: [x,y,z], bevel: 0.02 })` |
| wheel, pipe, post, leg | `cylinder({ radius, height, segments: 16 })` (Y-axis; wheels `rot: [0, 0, Math.PI / 2]`) |
| bottle, vase, leg | `lathe({ profile: [[r, y], ...], segments: 20 })` bottom-to-top, `r >= 0` |
| hull, canopy, roof | `loft({ sections: [{ z, points }] })`, equal counts |
| handle, rail, cable, strap | `tube({ points, radius })` / `sweepCurve(points, opts)` |
| sign, gable, bracket | `extrude({ points, depth })` XY, centred on Z |
| slats, bars, bolts | loop + `transformGeometry` + `mergeGeometries` / `arrayGeometry` |
| head, boulder, knob, body | `sphere`/`cone`/`torus`, or SDF `sdSphere`/`sdBox`/`sdCapsule` + `sdfSmoothUnion` → `sdfMesh` |

## API cheat sheet

- `defineAsset({ name, title?, units?, background?, palette, budget?, views?, rig?, animations?, build })` — one `export default`; imports only from `"tideforge"`.
- `group(name, children, tf?)` · `part(name, geometry, materialKey | MaterialSpec, tf?, { skin?: true | ["bone"] })` · `anchor(name, tf?)` · `at(node, tf)` · `place(node, tf)`. Transforms `pos`, `rot` (radians), `scale`, `quat` — **not** `position`/`rotation`.
- Primitives: `box`, `cylinder`, `cone`, `sphere`, `torus`, `lathe`, `loft`, `tube`, `extrude`, `flatFaces`, `flatGeometry`, `smoothNormals` (args: chooser above + `tideforge-recipe`).
- Helpers: `transformGeometry(g, tf)` · `mergeGeometries([...])` · `quatFromEulerXYZ`, `quatMultiply`, `quatLookAt`, `TAU`, `DEG` · ops `mirrorGeometry`, `arrayGeometry`, `solidifyGeometry`, `weldGeometry`, `subdivideGeometry`, `decimateGeometry`, `booleanGeometry`, `bend/twist/taper/shearGeometry`, `sweepCurve`.
- Material: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?, maps?, mapSize?, baked? }`; maps/bake/presets: `tideforge-materials`.
- v0.4.0 (SDF, humanoid, kits, bake, LOD, collision, clips): **Hero pipeline** + `tideforge-recipe`.
- `views: { hero: { eye, target, fov? } }` → glTF cameras + `./tideforge view --camera NAME`.

## Hero pipeline (characters, outfits, baked gear, rig + clips)

`humanoidBase({ resolution: 48, pose })` → `BASE` (40–60 blockout, 72–90 final; gear on `BASE.landmarks.frames`); `rig: humanoidRig(BASE.landmarks)`; `animations: [humanoidClip("idle" | "aim" | "walk")]`; visible parts: `{ skin: true }` (5th `part` arg). Clothes `garmentShell(BASE.body, { offset, thickness, keep: bodyRegionMask(lm, opts), folds })`; kits (`tacticalVest`, `helmet`, `backpack`, `rifle`, `boots`, ...). Bake `unwrapAtlas` → `bakeMaps` → palette `baked`; `lodChain` → `group("lods", ...)`; `collisionProxy` → `group("collision", ...)` (exported, skipped in previews). Exact calls: `tideforge-recipe`. Low res/bake until final — hero checks are 5–10× slower in the tiny binary.

## Hard rules

- **Texture every major surface** (`maps`/`materialPreset` on hero assets); flat only glass, emissive, rubber, tiny parts. 4–8 palette keys, use every one.
- Bevel boxes > 20 cm (`0.01–0.03`); split slabs into panels, seams, trim. Roughness: polished 0.05–0.3 · brushed/paint 0.3–0.5 · wood 0.65–0.85 · masonry 0.8–0.92 · cloth/leather/rubber 0.7–0.95. Metallic: real 0.85–0.95, else ≤ 0.05 (paint ≤ 0.2).
- Muted colors (3–5 + accent); glass `alpha < 1` needs `doubleSided: true`; lamps `emissive` + `emissiveStrength 0.5–1.5`.
- Explicit `budget`: props 15–30k tris / 0.6–1.2 MB / 80–150 parts; characters + gear 40–120k / 3–8 MB / 150–260 parts (defaults 40k/2MB/400).
- Unique names; Y-up metres; feet `y = 0`. `{ skin: true }`/`animations` need top-level `rig`. Bake: `low` needs 0..1 UVs (`unwrapAtlas`), `high` < ~15k tris.
- **One realism/detail pass before done** — never ship a bare blockout. Never print `manifest.json`, `report.json`, GLB or base64; never commit/push/delete without approval. Same error ×3 → stop, report BLOCKED with command + error.

## Quick fixes

| Symptom | Fix |
| --- | --- |
| `err recipe.ts: …` | fix the reported line/token, rerun |
| `TF020–TF023` budget | merge parts, lower segments (cyl 16, sphere 16×10), or raise it |
| `TF042` unused palette key (warn) | use it or delete it |
| `TF048` texture budget | lower `mapSize`, reuse kinds, raise `budget.textureCount` / `textureBytes` |
| `TF070–TF074` rig/weights | unique bones, valid parents, skin only with a rig (`TF071` = no `rig`) |
| SDF empty/holey | `resolution` ≥ 8, bounds enclose shape, radius > grid cell |
| Bake seam/slow | raise `padding`/`cage`; lower `size`/`aoSamples`/high tris |
| Toy/blockout look | FAIL — fix forms, proportions, details to reference |
| Floating/sunk | feet `y = 0`; box centre `y + height / 2` |
| Wrong silhouette/colour | fix W : H : D + 3–5 colours first, then biggest part |
| Anything else | load `tideforge-debug` |

## Other commands

- Edit approved asset: `./tideforge quick recipes/<name>.ts --out out/<name>_new --against out/<name>` → exit 1 = regression; fix, rebuild to `out/<name>`.
- `./tideforge skill <name>` / `skill --install` · `./tideforge mcp` · `./tideforge learn` · `./tideforge refs "<subject>" [--again]`. Full CLI flags: `docs/CLI.md`.

## Final report (4 lines)

```
Built `recipes/<name>.ts` → `out/<name>/<name>.glb` + `views.png`.
Stats: Nt tris, Nv verts, KB, N parts, bounds W×H×D m; gremlins: 0 err, N warn.
Matches reference: silhouette/proportions/materials/textures/details — <any gap honestly>.
Next: <optional close-up / formats / regression step>.
```
