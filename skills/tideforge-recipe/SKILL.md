---
name: tideforge-recipe
description: Tideforge recipe builder manual: part breakdown menus with real sizes for crate, table, chair, barrel, lantern, sword, car, house, tree and character; minimal recipe, API signatures, copy-paste shape patterns and common recipe mistakes. Load when writing or editing a recipe.
---

# Recipe builder manual

One file, one `export default defineAsset({...})`, only `import ... from "tideforge"`.
Copy the minimal complete recipe below into `recipes/<name>.ts`, then swap parts/palette for your object.
Y-up, metres, front +Z, feet on `y = 0`. Reference block as a `// REFERENCE ...` comment on top.

## Part breakdown menu (copy the parts, change sizes and materials)

- **Crate / chest** — main box `[W,H,D]` bevel 0.02 at `y=H/2`; 2 iron bands `[0.06,H+0.01,D+0.01]` at `x=±0.3W`; lid seam box `[W+0.01,0.03,D+0.01]` at `y=0.68H`; latch `[0.1,0.085,0.03]` at `z=D/2+0.02`; optional 4 corner posts.
- **Table** — top `[W,0.04,D]` at `y=0.75` (slats merged for wood); 4 legs `[0.07,0.73,0.07]` inset 0.1 from corners at `y=0.365`; 2 long + 2 short apron rails under the top; optional lower stretchers.
- **Bench** — seat `[1.5,0.04,0.5]` at `y=0.45`; 4 legs `[0.06,0.43,0.06]`; 2 armrests or backrest posts + 2–3 slats up to `y=0.9`. Use `mergeGeometries` for slats.
- **Chair** — seat box `[0.45,0.05,0.45]` at `y=0.45`; 4 legs `0.045` square (back legs rise to `y=0.95` as back posts); 2–3 back slats between posts; 2–4 side stretchers at `y=0.2`.
- **Barrel / pot / vase** — `lathe` profile bottom-to-top with `r=0` at both ends; barrel bulges at mid height, add 3–5 thin cylinder/torus hoops; pot = lathe body + rim + soil disk; scale `segments` 16–24.
- **Lantern / lamp** — base cylinder/lathe; stem cylinder; glass body or shade (emissive warm material, alpha 0.35 + `doubleSided` for glass); top cap + ring `torus`; 4–6 parts total.
- **Sword / axe / tool** — blade = thin long box or `extrude` (0.6–1.0 m long, 0.04 thick) with bevel; guard box crossing; grip cylinder; pommel sphere; metal blade polished `roughness 0.2–0.3, metallic 0.9`, dark grip.
- **Car / cart** — body box `[1.8,0.42,4.1]` bevel 0.14 at `y=0.52`; hood/trunk boxes; glass cabin box `[1.5,0.5,1.9]` at `y~1.0`; roof; 4 wheels `cylinder({radius:0.34,height:0.24})` rotated `[0,0,Math.PI/2]` at `x=±0.86, z=±1.3, y=radius`; bumpers, grille, 2 headlights, 2 taillights. Wheel radius ≈ 0.22 × car height.
- **House / hut** — floor slab; 4 walls (front split in two + lintel for the door opening); door box; window pane + sill/head trim; 2 gable triangles via `extrude`; 2 tilted roof slabs (rotate around Z, overhang 0.2 m); chimney; optional steps.
- **Tree / rock** — tree: tapered trunk `cylinder({radiusTop:0.08,radiusBottom:0.18,height:2})` + 2–4 overlapping spheres/flattened spheres for crown; rock: 2–3 rotated/squashed spheres or beveled boxes clustered, grey stone palette.
- **Character blockout** — head sphere radius ≈ height/14 at `y≈1.8`; neck; tapered torso cylinder; hips box; belt; 2 leg cylinders + 2 boot boxes; 2 arm cylinders angled slightly + hand spheres; shoulders box. ~14 parts, height 1.75–1.95 m, limbs slightly apart.

## Minimal complete recipe

```ts
import { defineAsset, group, part, box, cylinder } from "tideforge";

export default defineAsset({
  name: "my_asset",
  title: "My Asset",
  description: "One sentence.",
  units: "meters",
  background: "#12151a",
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 60, maxDimension: 3 },
  views: {
    hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 },
  },
  build: () => [
    group("root", [
      part("body", box({ size: [1.2, 0.5, 0.8], bevel: 0.02 }), "oak", { pos: [0, 0.25, 0] }),
      part("post", cylinder({ radius: 0.06, height: 0.8, segments: 16 }), "steel", { pos: [0, 0.9, 0] }),
    ]),
  ],
});
```

## API

- `group(name, children, transform?)` · `part(name, geometry, materialKey | MaterialSpec, transform?)` · `at(node, transform)` · `place(node, transform)`
- `transform`: `{ pos?: [x,y,z], rot?: [rx,ry,rz] /* radians */, scale?: number | [x,y,z], quat?: [x,y,z,w] }`
- `box({ size:[x,y,z], bevel? })` centred · `cylinder({ radius | radiusTop/radiusBottom, height, segments?, cap?, flat? })` axis Y · `cone({ radius, height, segments? })` · `sphere({ radius?, widthSegments?, heightSegments?, flat? })`
- `torus({ radius?, tube?, radialSegments?, tubularSegments? })` in XZ · `lathe({ profile: [[r,y],...], segments?, cap? })` bottom-to-top, `r>=0` · `loft({ sections: [{ z, points: [[x,y],...] }], cap?, smooth? })` equal point counts · `tube({ points: [[x,y,z],...], radius, radialSegments?, closed? })` · `extrude({ points: [[x,y],...], depth })` XY polygon along Z, centred on `z=0`
- Helpers: `transformGeometry(g, transform)` · `mergeGeometries([...])` · `flatFaces(faces, center?)` · `flatGeometry(pos, idx)` · `smoothNormals(pos, idx)` · `quatFromEulerXYZ`, `quatMultiply`, `quatFromTo`, `quatLookAt`, `TAU`, `DEG`
- Material inline: `{ color: "#rrggbb", roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?: "wood"|"metal"|"fabric"|"stone"|"checker" }`

## Shape patterns (copy these)

```ts
// Merged slats: one part, one material
const slats = [];
for (let i = 0; i < 5; i++) {
  slats.push(transformGeometry(box({ size: [1.2, 0.03, 0.09], bevel: 0.006 }), { pos: [0, 0.45, -0.24 + i * 0.12] }));
}
const seat = mergeGeometries(slats);

// Wheels (cylinder default axis is Y -> rotate around Z by 90 degrees)
for (const [x, z, tag] of [[-0.8, 1.2, "fl"], [0.8, 1.2, "fr"], [-0.8, -1.2, "rl"], [0.8, -1.2, "rr"]])
  part(`wheel_${tag}`, cylinder({ radius: 0.34, height: 0.24, segments: 20 }), "rubber", { pos: [x, 0.34, z], rot: [0, 0, Math.PI / 2] });

// Turned shape: lathe profile bottom-to-top, r=0 ends
const profile: Array<[number, number]> = [[0, 0], [0.22, 0], [0.24, 0.04], [0.14, 0.30], [0.10, 0.52], [0, 0.52]];
part("vase", lathe({ profile, segments: 20 }), "ceramic");

// Loft body: equal point count per Z station
const ring = (w: number, h: number): Array<[number, number]> => [[-w, 0], [-w * 0.7, h], [w * 0.7, h], [w, 0]];
const hull = loft({ sections: [{ z: -2, points: ring(0.6, 0.7) }, { z: 0, points: ring(0.9, 1.0) }, { z: 2, points: ring(0.4, 0.8) }] });

// Tilted roof slabs: rotate around Z
const a = Math.atan2(0.8, 1.65);
part("roof_r", box({ size: [1.9, 0.09, 2.8] }), "roof", { pos: [0.825, 2.7, 0], rot: [0, 0, -a] });
part("roof_l", box({ size: [1.9, 0.09, 2.8] }), "roof", { pos: [-0.825, 2.7, 0], rot: [0, 0, a] });
```

## Common recipe mistakes

- `position` / `rotation` do nothing → use `pos` / `rot`; rotations are radians (`Math.PI / 2`, not 90).
- Material key not in `palette` → the third `part(...)` argument must match a palette key string exactly.
- Duplicate part/group name → names must be unique across the whole scene.
- Cylinder lying flat? It is Y-axis by default → add `rot: [0, 0, Math.PI / 2]` for wheels/axles.
- Lathe comes out inside-out or open → profile must go bottom-to-top with `r >= 0`, ending at `r = 0` or `cap: true`.
- Loft error → every section needs the same number of `points`.
- Extrude wrong depth/position → it is centred on `z = 0` and goes from `-depth/2` to `+depth/2`.
- Negative scale flips normals/winding → mirror by rebuilding or rotating instead.
- Missing `export default` or `build` not returning an array → keep `export default defineAsset({...})` and `build: () => [group("root", [...])]`.

## Clean geometry rules

- Close solids: boxes and cylinders cap by default; lathe profile ends at `r=0` or `cap:true`; `cap:false` only for open tubes/glass shades.
- Bevel boxes > 20 cm (`0.01`–`0.03`); small details can stay unbeveled.
- Segments: small 8–12, normal 12–24, hero ≤ 32. Cylinder 12–20, sphere 16×10–24×16, torus 8×24.
- Soft/organic shapes: smooth normals; hard/angular parts: `flat: true` or `flatGeometry`.
- One material per part; static same-material pieces → `mergeGeometries` (one part, one draw call).
- Budget explicit in every recipe; code default is 40,000 tris / 2,000,000 bytes / 400 parts.
- Every palette key used (unused warns `TF042`); part names unique; feet on `y=0`; centres on X/Z.
