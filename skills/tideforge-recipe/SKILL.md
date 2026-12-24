---
name: tideforge-recipe
description: Tideforge recipe API one-pager and copy-paste shape patterns: defineAsset, primitives (box/cylinder/cone/sphere/torus/lathe/loft/tube/extrude), parts/groups/transforms, materials, budgets, camera presets, merged arrays and clean-geometry rules. Load when writing or editing a recipe.
---

# Recipe reference

One file, one `export default defineAsset(...)`, only `import ... from "tideforge"`.
Y-up, metres, front +Z. Start from `tideforge new <name> --template prop|furniture|vehicle|building|character`.

## Minimal recipe

```ts
import { defineAsset, group, part, box, cylinder } from "tideforge";

export default defineAsset({
  name: "my_asset",                 // [a-zA-Z0-9][a-zA-Z0-9_-]*, matches file name
  title: "My Asset",
  description: "One sentence.",
  units: "meters",
  background: "#12151a",            // preview backdrop
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 60, maxDimension: 3 },
  views: {                          // presets -> manifest + glTF cameras + view --camera NAME
    hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 },
  },
  build: () => [
    group("root", [
      part("body", box({ size: [1.2, 0.5, 0.8], bevel: 0.02 }), "oak", { pos: [0, 0.25, 0] }),
      part("post", cylinder({ radius: 0.06, height: 0.8, segments: 12 }), "steel", { pos: [0, 0.9, 0] }),
    ]),
  ],
});
```

## API

- `group(name, children, transform?)` · `part(name, geometry, materialKey | MaterialSpec, transform?)` · `at(node, transform)` · `place(node, transform)`
- `transform`: `{ pos?: [x,y,z], rot?: [rx,ry,rz] /*radians*/, scale?: number | [x,y,z], quat?: [x,y,z,w] }`
- `box({ size:[x,y,z], bevel? })` — centred; bevel clamped to 45% of smallest half-extent.
- `cylinder({ radius | radiusTop/radiusBottom, height, segments?, cap?, flat? })` — axis Y, centred.
- `cone({ radius, height, segments?, flat? })` — base at -height/2, tip at +height/2.
- `sphere({ radius?, widthSegments?, heightSegments?, phiStart?, phiLength?, thetaStart?, thetaLength?, flat? })`.
- `torus({ radius?, tube?, radialSegments?, tubularSegments?, arc?, flat? })` — lies in XZ plane.
- `lathe({ profile: [[r,y],...], segments?, cap?, flat? })` — profile bottom-to-top, r>=0; end at r=0 or `cap:true` to close.
- `loft({ sections: [{ z, points: [[x,y],...] }], cap?, smooth? })` — equal point counts, Z stations.
- `tube({ points: [[x,y,z],...], radius, radialSegments?, closed?, caps? })` — through every point.
- `extrude({ points: [[x,y],...], depth })` — XY polygon extruded along Z, centred on z=0.
- `transformGeometry(g, transform)` — bake a transform into geometry (for merged arrays).
- `mergeGeometries(geoms)` — merge parts into one geometry (same material → one draw call/part).
- `flatFaces(faces: Vec3[][], center?)` — manual flat-shaded polygons (closed solid when `center` given).
- `flatGeometry(positions, indices)` · `smoothNormals(positions, indices)` — low-level normals.
- `quatFromEulerXYZ([rx,ry,rz])`, `quatMultiply`, `quatFromTo`, `quatLookAt`, `TAU`, `DEG`.
- Material: palette key, or inline `{ color:"#rrggbb", roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?: "wood"|"metal"|"fabric"|"stone"|"checker" }`.

## Shape patterns (copy these)

**Merged slats / repeated parts** (one part, one material):
```ts
const slats = [];
for (let i = 0; i < 5; i++) {
  slats.push(transformGeometry(box({ size: [1.2, 0.03, 0.09], bevel: 0.006 }), { pos: [0, 0.45, -0.24 + i * 0.12] }));
}
const seat = mergeGeometries(slats);
```

**Wheels (axis X)** — cylinder default axis is Y, rotate around Z by 90°:
```ts
for (const [x, z, tag] of [[-0.8, 1.2, "fl"], [0.8, 1.2, "fr"], [-0.8, -1.2, "rl"], [0.8, -1.2, "rr"]])
  part(`wheel_${tag}`, cylinder({ radius: 0.34, height: 0.24, segments: 20 }), "rubber", { pos: [x, 0.34, z], rot: [0, 0, Math.PI / 2] });
```

**Turned / round shape** — `lathe` profile bottom-to-top with r=0 ends:
```ts
const profile: Array<[number, number]> = [[0, 0], [0.22, 0], [0.24, 0.04], [0.14, 0.30], [0.10, 0.52], [0, 0.52]];
part("vase", lathe({ profile, segments: 20 }), "ceramic");
```

**Loft body** — stations along Z, same point count:
```ts
const ring = (w: number, h: number): Array<[number, number]> => [[-w, 0], [-w * 0.7, h], [w * 0.7, h], [w, 0]];
const hull = loft({ sections: [{ z: -2, points: ring(0.6, 0.7) }, { z: 0, points: ring(0.9, 1.0) }, { z: 2, points: ring(0.4, 0.8) }] });
```

**Gable / flat panel** — `extrude` XY polygon along Z:
```ts
part("gable", extrude({ points: [[-1.4, 2.3], [1.4, 2.3], [0, 3.0]], depth: 0.12 }), "siding", { pos: [0, 0, -1.14] });
```

**Roof slabs / tilted boxes** — rotate around Z (pitch) or X:
```ts
const a = Math.atan2(0.8, 1.65);
part("roof_r", box({ size: [1.9, 0.09, 2.8] }), "roof", { pos: [0.825, 2.7, 0], rot: [0, 0, -a] });
part("roof_l", box({ size: [1.9, 0.09, 2.8] }), "roof", { pos: [-0.825, 2.7, 0], rot: [0, 0, a] });
```

## Clean-geometry rules

- Close solids: cap boxes/cylinders; lathe profile ends at r=0 or `cap:true`; `cap:false` only for open tubes/glass shades.
- Bevel every box bigger than 20 cm (`0.01`–`0.03`); sharp boxes look like programmer art.
- Segments: small 8–12, normal 12–24, hero ≤32; cylinder 12–20, sphere 16×10–24×16, torus 8×24.
- Hard/angular parts: use `flat: true` or `flatGeometry`. Smooth organic parts: leave smooth.
- One material per part; split parts when the material changes. Static same-material pieces → `mergeGeometries`.
- Scale at the node or with `transformGeometry`, never negative scale (flips normals/winding).
- Feet on `y = 0`, centre the asset on X/Z, front +Z, real-world metres.
- Every palette key should be used (unused → TF042 warning). Every part name unique across the whole scene.
- Budgets: explicit in every recipe (templates use 6–12k tris / 250–400 KB / 40–100 parts). Code default is 40,000 tris / 2,000,000 bytes / 400 parts.
- Reference block comment at the top of the recipe (from `tideforge-reference`).
