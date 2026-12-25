# Tideforge recipe API

A recipe is one self-contained TypeScript file that imports only from `"tideforge"` and default-exports a `defineAsset({...})` scene. No relative imports, no network, no packages. Start from a realistic textured template with `tideforge new <template> <name> --quick` (`lantern`, `bench`, `crate`, `house`), then edit parts and palette to match the real object.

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
    oak: { color: "#8a5a32", roughness: 0.80, metallic: 0.02, texture: "wood" },
    iron: { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
    brass: { color: "#c39445", roughness: 0.30, metallic: 0.92, texture: "metal" },
  },
  budget: { triangles: 30000, bytes: 1_200_000, parts: 150 },
  views: {                               // optional camera presets → glTF cameras + `view --camera`
    hero: { eye: [1.0, 0.8, 1.3], target: [0, 0.4, 0], fov: 30 },
  },
  build: () => [
    group("root", [
      part("base", box({ size: [1, 0.8, 1], bevel: 0.03 }), "oak", { pos: [0, 0.4, 0] }),
      part("band", cylinder({ radius: 0.45, height: 0.08, segments: 20 }), "iron", { pos: [0, 0.55, 0] }),
      part("latch", box({ size: [0.12, 0.1, 0.03], bevel: 0.008 }), "brass", { pos: [0, 0.58, 0.52] }),
    ]),
  ],
});
```

## Realistic asset guidelines

Tideforge is built for **realistic, textured PBR assets**, not flat-colored toys. The embedded skills enforce these habits; follow them in every recipe:

1. **Texture every major surface by default.** Use `wood | metal | fabric | stone | brick | concrete | rust | leather | paint | skin | nylon | ripstop | denim | rubber | camo`. Leave flat color only for glass, emissive and tiny parts. Prefer `materialPreset("camo" | "steel" | "brass" | "leather" | ...)` (17 built-in character/gear materials with maps) or reuse texture kinds across palette keys to keep GLB bytes reasonable.
2. **Use honest PBR values.** Real metals `metallic 0.85–0.95`; wood, stone, brick, concrete, fabric, leather, rubber, plastic, ceramic, glass `0–0.05`; painted metal `0.0–0.2`. Roughness: polished `0.05–0.3`, brushed/paint `0.3–0.5`, wood `0.65–0.85`, masonry `0.8–0.92`, fabric/leather/rubber `0.7–0.95`.
3. **Model real forms, not a blockout.** Bevel boxes larger than 20 cm (`0.01–0.03`), split big slabs into panels with seams, add thickness, rims, lips, trim, fasteners, straps, vents and wear. Use muted reference-sampled colors and 4–8 palette keys.
4. **Use references, then do a realism pass.** Fetch/view 4 real reference photos as one numbered 2K `refs.png` sheet (`tideforge refs`; rerun with `--again` for a fresh batch if weak) or use your own tools, study materials and detail close-ups, compare against `views.png`, fix the biggest mismatch, then spend one dedicated pass on textures, secondary forms and hardware.
5. **Be honest about the preview.** `views.png` is a CPU studio check render. The GLB carries PBR metallic-roughness materials with authored UVs, optional albedo/normal/ORM maps and tangents; final photorealism depends on geometry/detail in the recipe and on HDRI/PBR lighting in Blender, Godot, three.js, etc.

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

All built-in primitives author UVs (1 UV unit = 1 metre) and preserve them through `mergeGeometries`/`transformGeometry`. Custom geometry can use `ensureGeometryUv(g)`, `uvBox`, `uvPlanar`, `uvCylindrical`, `uvSpherical`, `uvTransform(g, { scale?, offset?, rotation? })`; `computeTangents(g)` returns Float32 `VEC4` tangents (unit xyz + handedness w, glTF convention, bitangent = `cross(N, T) * w`) for normal-mapped exports.

## Nodes and transforms

- `group(name, children, transform?)`
- `part(name, geometry, materialKey | MaterialSpec, transform?)`
- `at(node, transform)`, `place(node, transform)`
- Transforms accept `{ pos, rot, scale, quat }` (radians, Y-up, metres). `quatFromEulerXYZ`, `quatMultiply` and `TAU` are exported for quaternion math.

- `anchor(name, transform?)` creates a named empty socket node exported in glTF (node + extras) and listed in `manifest.anchors`.

## Rig, skinning and anchors

Add a top-level `rig` to `defineAsset` and pass `{ skin }` as the 5th argument to `part`:

```ts
rig: {
  bones: [
    { name: "root", pos: [0, 0, 0] },
    { name: "spine", parent: "root", pos: [0, 1, 0], rot: [0, 0, 0.2] },
    { name: "arm", parent: "spine", pos: [0.3, 1.6, 0] },
  ],
  pose: { arm: [0, 0, -0.5] }, // optional preview-only Euler deltas (radians)
},
build: () => [
  part("body", box({ size: [0.5, 1.6, 0.3] }), "cloth", { pos: [0, 0.8, 0] }, { skin: true }),
  part("bracer", box({ size: [0.12, 0.3, 0.14], bevel: 0.01 }), "metal", { pos: [0.3, 1.5, 0] }, { skin: ["arm"] }),
],
```

- `bones`: unique non-empty names, valid parent names, no cycles, finite `pos`/`rot`; `pos` is the world rest position in metres, `rot` local rest Euler XYZ radians. Bone nodes are exported in glTF hierarchy with inverse bind matrices.
- `opts.skin`: `true` = all bones (deterministic distance-falloff auto weights), `string[]` = rigid attachment to the named bone (weight 1), omitted/`false` = unskinned. Weights are capped at 4 normalized influences per vertex (`JOINTS_0` + `WEIGHTS_0`).
- `rig.pose` changes only the preview rest/pose render (useful for checking deformation); exported GLB stays in rest pose.
- `manifest.rig` summarizes bones, skinned parts, max influences and weight errors; `inspect` reports rig stats; diagnostics use `TF070`–`TF079`.
- Static assets without `rig`/`skin`/`anchor` export byte-identically to v0.2.0.

## Shape ops, deformers and sweeps

All operations take a `Geometry`, never mutate the input and return a fresh `Geometry` with valid UVs and unit normals (stale tangents are dropped; normal-mapped exports recompute them):

| Function | What it does |
| --- | --- |
| `mirrorGeometry(g, "x" \| "y" \| "z", { merge? })` | Original + mirrored copy with reversed winding; `merge` (default true) welds the plane seam |
| `arrayGeometry(g, { count, offset?, rotation?, scale? })` | `count` copies; copy `i` gets `offset*i`, Euler `rotation*i`, `scale^i` |
| `solidifyGeometry(g, thickness)` | Closed shell two-sided offset |
| `weldGeometry(g, tolerance?)` | Merge near-duplicate vertices, drop degenerates |
| `subdivideGeometry(g, levels?, { smooth? })` | Catmull-Clark smooth (default) or linear midpoint split |
| `decimateGeometry(g, { ratio? \| targetTriangles? })` | Deterministic vertex-clustering reduction preserving bounds |
| `booleanGeometry(a, b, "union" \| "difference" \| "intersect")` | BSP solid CSG; best on closed manifold meshes |
| `bendGeometry` / `twistGeometry` / `taperGeometry` / `shearGeometry(g, { axis?, ... })` | Axis deformers (`angle` for bend/twist, `amount` for taper/shear) |
| `sweepCurve(points, { radius? \| width?, radialSegments?, thickness?, taper?, closed?, caps?, up? })` | Round tube or ribbon/strap along a polyline |

## Materials

`{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?, maps?, mapSize? }`

- Texture kinds: `"wood" | "metal" | "fabric" | "stone" | "brick" | "concrete" | "rust" | "leather" | "paint" | "skin" | "nylon" | "ripstop" | "denim" | "rubber" | "camo" | "checker"` (`checker` is for diagnostics).
- Material presets: `materialPreset(name, overrides?)` returns a fresh ready-to-use material; names are `skin`, `skinDark`, `nylon`, `ripstop`, `camo` (multi-zone woodland albedo from `camo` albedo map), `denim`, `leather`, `leatherBlack`, `rubber`, `polymer`, `gunmetal`, `steel`, `brass`, `wornMetal`, `glass`, `canvas`, `mud`. `MATERIAL_PRESETS` / `MATERIAL_PRESET_NAMES` expose the library; presets resolve and dedupe like inline palette objects.
- `texture`: legacy 128×128 embedded greyscale albedo PNG multiplied by the material color, sampled on authored UVs (1 UV unit = 1 m; `TEXCOORD_0` is exported for every mesh).
- `maps: { albedo?: kind, normal?: kind, orm?: kind, normalScale?: number }`: opt into generated PBR maps, size from `mapSize` `256 | 512 | 1024 | 2048` (default 256); `normalScale` must be `≥ 0` (default 1). If both `texture` and `maps.albedo` are set, `maps.albedo` wins.
  - `albedo` → `baseColorTexture`: deterministic monochrome pattern multiplied by the material color (`camo` is the exception: its albedo map carries four woodland colour zones).
  - `normal` → `normalTexture` (tangent space, OpenGL/glTF +Y-up green, `normalScale`); meshes for normal-mapped materials export `TANGENT` (`VEC4`) alongside `TEXCOORD_0`.
  - `orm` → one packed texture used as both `occlusionTexture` and `metallicRoughnessTexture` (R ambient occlusion, G roughness, B metallic); `metallicFactor`/`roughnessFactor` are set to 1 when ORM is present. ORM is not applied to the legacy `texture`-only path.
  - PNGs are embedded in GLB/glTF and written as sidecar PNGs for `obj` export (`vt` coords, `f v/vt/vn`, MTL `map_Kd`/`norm`/`map_Pr`). Textures are deduplicated per kind + channel + size, so reusing kinds keeps files small.
- Palette entries are referenced by key from `part(...)`; unused palette keys are reported by `inspect` (`TF042`).
- Alpha (`alpha < 1`, exported as `BLEND`) is for glass/water/fx only; pair with `doubleSided: true` for glass. Emissive materials use `emissive` + `emissiveStrength` (0.5–1.5).

## Views and cameras

`views: { name: { eye: [x,y,z], target: [x,y,z], fov? } }` — world-space camera presets (eye ≠ target, `fov` 1–179, default 45).

- Listed in `manifest.views`.
- Exported as glTF `cameras` + scene nodes `view_<name>` (validated by `inspect`).
- Rendered by `tideforge view --camera <name>` → `view_<name>.png`.

## Budgets

Code default: 40,000 tris / 2,000,000 GLB bytes / 400 parts. Set an explicit `budget` in every recipe and add `maxDimension` to cap size. Optional `textureCount` and `textureBytes` caps enable the `texture-budget` check (gremlin `TF048`) when set. Typical realistic assets use **15–30k tris / 0.6–1.2 MB / 80–150 parts**; simple props can stay lower (5–10k tris). A realistic nearby asset should not exceed the 40k/2 MB defaults without a deliberate reason.

## Honest limits

- Textures and PBR maps are procedurally generated by Tideforge and deterministic across runtimes; recipes cannot load external image files yet. There is no unwrap, texture atlas or bake pipeline — UVs come from the primitives, UV helpers, shape ops or custom geometry. Previews sample the same authored UVs and generated maps as the GLB.
- Rigging covers rest-pose skeletons, auto/rigid skin weights and glTF skins; keyframe animation, morph targets, IK and LOD generation are not in this release.
- The preview renderer uses a fixed studio rig (three lights, hemisphere ambient, fake environment reflection, SSAO, soft ground shadow); it does not use the recipe texture as an HDRI or render global illumination.
- Final photorealism depends on recipe quality and the engine's lighting; the GLB is standard glTF 2.0 metallic-roughness PBR with UVs/tangents and works in Blender, Godot, three.js and other PBR viewers.

## Full reference

The front-door `tideforge` skill (`tideforge skill tideforge`) covers the fast path and API cheat sheet; the `tideforge-recipe`, `tideforge-materials` and `tideforge-reference` helpers and the MCP tool `tideforge_api` add full menus, palettes and examples.
