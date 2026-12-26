---
name: tideforge-recipe
description: Tideforge recipe manual: part menus, realistic starter, realism pass, shape patterns and mistakes, plus the v0.4 hero pipeline (humanoidBase, garmentShell, gear kits, unwrapAtlas/bakeMaps, LOD/collision, humanoidRig/clips, SDF). Load when editing a recipe.
---

# Recipe builder manual

One file, one `export default defineAsset({...})`, only `import ... from "tideforge"`. API: `tideforge` skill. Y-up, metres, front +Z, feet `y = 0`. Add `// REFERENCE ...` on top.
**Goal: realistic, textured, production asset — not a flat toy.** Menus are blockouts: add textures, bevels, detail. Scaffold: `./tideforge new <template> <name> [--quick]`.

## Part breakdown menu (blockout sizes — then add detail)

- **Crate / chest** — body `[W,H,D]` bevel 0.02 at `y=H/2`; 2 iron bands `[0.06,H+0.01,D+0.01]` at `x=±0.3W`; lid seam at `y=0.68H`; latch `[0.1,0.085,0.03]` at `z=D/2+0.02`.
- **Table / bench / Chair** — table top `[W,0.04,D]` at `y=0.75`, 4 legs `[0.07,0.73,0.07]` inset 0.1; bench seat `[1.5,0.04,0.5]` at `y=0.45`, legs `[0.06,0.43,0.06]`, back slats to `y=0.9`; chair seat `[0.45,0.05,0.45]` at `y=0.45`, 4 legs `0.045` (back to `y=0.95`), 2–3 slats, stretchers at `y=0.2`.
- **Barrel / pot / vase** — `lathe` bottom-to-top, `r=0` ends; 3–5 hoops; pot = body + rim + soil.
- **Lantern / lamp** — base cylinder/lathe; stem; glass shade (emissive, `alpha 0.35` + `doubleSided`); cap + `torus` ring; cage bars, handle.
- **Sword / axe / tool** — blade thin box/`extrude` (0.6–1.0 m, 0.04 thick) bevel; guard; grip cylinder (`leather`); pommel sphere; blade `roughness 0.2–0.3, metallic 0.9`.
- **Car / cart** — body `[1.8,0.42,4.1]` bevel 0.14 at `y=0.52`; hood/trunk; glass cabin; roof; 4 wheels `r=0.34, h=0.24` rot `[0,0,Math.PI/2]` at `x=±0.86, z=±1.3`; bumpers, grille, lights.
- **House / hut** — floor slab; 4 walls (front split + door lintel); door; window + trim; 2 gable triangles (`extrude`); 2 tilted roof slabs (overhang 0.2 m); chimney.
- **Tree / rock** — trunk `cylinder({ radiusTop: 0.08, radiusBottom: 0.18, height: 2 })` + 2–4 crown spheres; rock: squashed spheres/beveled boxes, grey `stone`.
- **Character blockout** — ~14 parts, 1.75–1.95 m; finished characters → **Hero pipeline** below.

## Realistic starter recipe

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
      part("band_l", box({ size: [0.07, 0.72, 0.82], bevel: 0.01 }), "iron", { pos: [-0.34, 0.36, 0] }),
      part("band_r", box({ size: [0.07, 0.72, 0.82], bevel: 0.01 }), "iron", { pos: [0.34, 0.36, 0] }),
      part("latch", box({ size: [0.11, 0.09, 0.035], bevel: 0.008 }), "brass", { pos: [0, 0.5, 0.42] }),
    ]),
  ],
});
```

## Realism / detail pass

1. **Texture pass:** every major surface uses its closest kind; flat only glass, emissive, rubber, tiny parts. Split big surfaces into panels/trim with close tones.
2. **Secondary forms:** break oversized boxes; add thickness, rims, chamfers, seams, recessed panels, vents.
3. **Hardware & wear:** rivets, bolts, hinges, straps, handles, brackets, stitching, scratches, rust, edge trim.
4. **Honesty:** grain along wood; brushed metal; paint/brick/concrete/leather/cloth per kind; metals 0.85–0.95. If `views.png` reads plastic/cluttered/single-colour, fix the biggest gap, rerun `quick`.

## Shape patterns (copy these)

```ts
// Merged slats
const slats = [];
for (let i = 0; i < 5; i++) slats.push(transformGeometry(box({ size: [1.2, 0.03, 0.09], bevel: 0.006 }), { pos: [0, 0.45, -0.24 + i * 0.12] }));
const seat = mergeGeometries(slats);

// Wheels (cylinder Y-axis -> rotate Z 90°)
for (const [x, z, tag] of [[-0.8, 1.2, "fl"], [0.8, 1.2, "fr"], [-0.8, -1.2, "rl"], [0.8, -1.2, "rr"]])
  part(`wheel_${tag}`, cylinder({ radius: 0.34, height: 0.24, segments: 20 }), "rubber", { pos: [x, 0.34, z], rot: [0, 0, Math.PI / 2] });

// Lathe: profile bottom-to-top, r=0 ends
const profile: Array<[number, number]> = [[0, 0], [0.22, 0], [0.24, 0.04], [0.14, 0.30], [0.10, 0.52], [0, 0.52]];
part("vase", lathe({ profile, segments: 20 }), "ceramic");
```

## Hero pipeline (characters, outfits, baked gear, rig + clips)

Examples: `examples/hero_operator.ts`, `examples/gear_mannequin.ts`. Exact types: `docs/API.md`.

1. **Sculpt + pose** — `BASE = humanoidBase({ resolution: 48, pose })` → `{ landmarks, body, head, hands, feet, eyes, irises, pupils, brows, hair, beard? }`; gear sits on `lm.frames` (`torso`, `head`, `handR/L`, `footR/L`, `thighR/L`, `kneeR/L`). `pose`: `torso`, `head`, `handR/L: { wrist, pole }` (IK), `shoulder/elbow/wrist/hip/knee/ankle` + `R/L`, `root`. 40–60 blocking, 72–90 final (defaults: res 104, head 42, hand 28, foot 30).
2. **Rig + clips** — `rig: humanoidRig(BASE.landmarks)` (18 bones, rest = your pose); `animations: [humanoidClip("idle"), humanoidClip("aim"), humanoidClip("walk")]` (2.4 / 1.8 / 1.0 s). Visible parts: `part(name, geom, mat, xf, { skin: true })` or `{ skin: ["head"] }`.
3. **Clothes** — `garmentShell(BASE.body, { offset, thickness, keep: bodyRegionMask(lm, { torsoHem, sleeves, legs, excludeHead }), folds: { amplitude, frequency, axis, seed } })`; `garmentTube({ profile: [{ y, rx, rz }], thickness })`; `clothPanel({ width, height, taper, drape, folds })`; `collar()`; place from `lm.frames` via `transformGeometry` / `applyPoseFrame`.
4. **Gear kits** (`KitPiece[]` = `{ name, geometry, material? }`): `tacticalVest()`, `tacticalBelt()`, `helmet()`, `backpack()`, `rifle({ optic: "holo" | "scope" | "iron" })`, `kneePad()`, `singleBoot()`, `boots()`, `magPouch({ count })`, `molleWebbing()`, `strap(points, { width, thickness, closed })`, `buckle()`, `zipper(points)`. Prefix `${prefix}_${p.name}`; skin them too.
5. **Bake** — `atlas = unwrapAtlas(decimateGeometry(low, { ratio: 0.3 }), { size: 512, padding: 4 })`, use `atlas.geometry` (0..1 UVs); `bake = bakeMaps(atlas.geometry, high, { size: 256 | 512, padding: 4, cage: 0.012, aoSamples: 6, color, pattern, roughness, metallic })`; `high` = merged pieces < ~15k tris; tune at 256, final 512. Palette: `baked: { color: "#ffffff", baked: { size: bake.size, albedo: bake.albedo, normal: bake.normal, orm: bake.orm } }` (`budget.textureCount` / `textureBytes` → `TF048`).
6. **LODs + collision** — `lodChain(g, { ratios: [0.5, 0.25], minTriangles })` → `[source, lod1, ...]`; `collisionProxy(g, "hull" | "box" | "sphere" | "capsule")`; put in `group("lods", ...)` / `group("collision", ...)` or name `*_lodN` / `col_*` — exported in GLB, skipped in previews. `seededRandom(seed)` + `humanoidVariation(seed)` for variants.

**SDF + ops** — `sdSphere(c, r)`, `sdBox(c, half, { round? })`, `sdCapsule(a, b, ra, rb?)`, `sdCylinder(c, r, halfH)`, `sdTorus(c, major, minor)` + `sdfUnion`, `sdfSmoothUnion(a, b, k)`, `sdfSmoothSubtract`, `sdfOffset`, `sdfOnion`, `sdfDisplace`, `sdfMirrorX`, `sdfTransform` → `sdfMesh(sdf, { min, max, resolution })` (bounds enclose shape, res ≥ 8). Ops: `mirrorGeometry`, `arrayGeometry`, `solidifyGeometry`, `weldGeometry`, `subdivideGeometry`, `decimateGeometry`, `booleanGeometry`, `bend/twist/taper/shearGeometry`, `sweepCurve`.

## Common recipe mistakes

- `position` / `rotation` do nothing → `pos` / `rot`; radians (`Math.PI / 2`, not 90).
- Material key not in `palette` → third `part(...)` arg must be a palette key; unused keys warn (`TF042`).
- Duplicate part/group name → unique across the whole scene.
- Cylinders are Y-axis → `rot: [0, 0, Math.PI / 2]` for wheels/axles.
- Lathe inside-out/open → bottom-to-top, `r >= 0`, end `r = 0` or `cap: true`; loft sections equal point count.
- Extrude is centred on `z = 0` (`-depth/2..+depth/2`); negative scale flips normals — rebuild/rotate instead.
- Missing `export default` or non-array `build` → keep `export default defineAsset({...})`, `build: () => [group("root", [...])]`.
- Custom geometry with `texture` → `ensureGeometryUv` or built-in primitive (`TF045`); close solids.
- Rig: `{ skin: true }` (5th `part` arg) without top-level `rig` → `TF071`; duplicate bones/bad parent → `TF070`.
- Bake: `low` without `unwrapAtlas`, tight bounds/bad cage, `high` > ~15k tris → seams/noise/slow.
