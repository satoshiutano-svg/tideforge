# Tideforge recipe API

A recipe is one self-contained TypeScript file that imports only from `"tideforge"` and default-exports a `defineAsset({...})` scene. No relative imports, no network, no packages.

```ts
import {
  defineAsset, group, part, box, cylinder, cone, sphere, torus, lathe, loft, tube, extrude,
  mergeGeometries, flatFaces, transformGeometry, quatFromEulerXYZ, TAU,
  type Geometry,
} from "tideforge";

export default defineAsset({
  name: "crate",                         // [a-zA-Z0-9_-]
  title: "Crate",
  units: "meters",
  background: "#101820",
  palette: {
    oak: { color: "#7a5230", roughness: 0.8, texture: "wood" },
    steel: { color: "#8a9199", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 120 },
  views: {                               // optional camera presets → glTF cameras + `view --camera`
    hero: { eye: [1.0, 0.8, 1.3], target: [0, 0.4, 0], fov: 30 },
  },
  build: () => [
    group("root", [
      part("base", box({ size: [1, 0.8, 1], bevel: 0.03 }), "oak", { pos: [0, 0.4, 0] }),
      part("band", cylinder({ radius: 0.45, height: 0.08, segments: 16 }), "steel", { pos: [0, 0.55, 0] }),
    ]),
  ],
});
```

## Assets

- `defineAsset({ name, title?, description?, units?, background?, palette, budget?, views?, build })`
- `name` must match `[a-zA-Z0-9_-]`.
- Coordinates: **Y-up, metres, front = +Z**; feet on `y = 0`.
- Part/group names must be unique across the whole asset.
- Put the `// REFERENCE ...` block comment at the top of the recipe (see the `tideforge-reference` skill).

## Geometry

| Primitive | Signature |
| --- | --- |
| Box | `box({ size: [x,y,z], bevel? })` |
| Cylinder | `cylinder({ radius | radiusTop / radiusBottom, height, segments?, cap?, flat? })` |
| Cone | `cone({ radius, height })` |
| Sphere | `sphere({ radius, widthSegments?, heightSegments? })` |
| Torus | `torus({ radius, tube, radialSegments?, tubularSegments?, arc? })` |
| Lathe | `lathe({ profile: [[r,y], ...], segments? })` |
| Loft | `loft({ sections: [{ z, points: [[x,y], ...] }], cap?, smooth? })` |
| Tube | `tube({ points: [[x,y,z], ...], radius, radialSegments?, closed? })` |
| Extrude | `extrude({ points: [[x,y], ...], depth })` — XY outline extruded along Z |

Helpers: `mergeGeometries`, `transformGeometry`, `flatFaces`, `flatGeometry`, `smoothNormals`, `triangulatePolygon`.

## Nodes and transforms

- `group(name, children, transform?)`
- `part(name, geometry, materialKey | MaterialSpec, transform?)`
- `at(node, transform)`, `place(node, transform)`
- Transforms accept `{ pos, rot, scale, quat }` (radians, Y-up, metres). `quatFromEulerXYZ`, `quatMultiply` and `TAU` are exported for quaternion math.

## Materials

`{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`

- `texture`: `"wood" | "metal" | "fabric" | "stone" | "checker"` — tileable procedural PNGs embedded in glTF/GLB with auto-generated `TEXCOORD_0` UVs (box-projected, 0.5 tiles/m) and drawn in previews.
- Palette entries are referenced by key from `part(...)`; unused palette keys are reported by `inspect` (`TF042`).

## Views and cameras

`views: { name: { eye: [x,y,z], target: [x,y,z], fov? } }` — world-space camera presets (eye ≠ target, `fov` 1–179, default 45).

- Listed in `manifest.views`.
- Exported as glTF `cameras` + scene nodes `view_<name>` (validated by `inspect`).
- Rendered by `tideforge view --camera <name>` → `view_<name>.png`.

## Budgets

Code default: 40,000 tris / 2,000,000 GLB bytes / 400 parts. Set an explicit tighter `budget` in every recipe (typical recipes use 6–12k tris / 250–400 KB) and add `maxDimension` to cap size.

## Full reference

The `tideforge-recipe`, `tideforge-materials` and `tideforge-reference` skills (`tideforge skill <name>`), or the MCP tool `tideforge_api`, document every option with examples.
