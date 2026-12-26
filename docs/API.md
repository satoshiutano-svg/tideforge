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

- `defineAsset({ name, title?, description?, units?, background?, palette, budget?, views?, rig?, animations?, build })`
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

## SDF sculpting

Signed distance fields (`Sdf = (x, y, z) => number`, negative inside, metres) mesh to smooth indexed geometry with naive surface nets:

```ts
import { sdSphere, sdCapsule, sdBox, sdfSmoothUnion, sdfSmoothSubtract, sdfMesh } from "tideforge";

const field = sdfSmoothSubtract(
  sdfSmoothUnion(
    sdSphere([0, 0.5, 0], 0.2),
    sdCapsule([0, 0.5, 0], [0, 1.1, 0], 0.12, 0.08),
    0.04,
  ),
  sdBox([0, 0.7, 0.16], [0.05, 0.05, 0.05], { round: 0.01 }),
  0.02,
);
const mesh = sdfMesh(field, { min: [-0.35, 0, -0.35], max: [0.35, 1.3, 0.35], resolution: 48 });
```

- Primitives: `sdSphere(center, radius)`, `sdEllipsoid(center, radii, rot?)`, `sdCapsule(a, b, ra, rb?)`, `sdBox(center, half, { round?, rot? })`, `sdCylinder(center, radius, halfHeight, { round?, rot? })`, `sdTorus(center, major, minor, rot?)`, `sdPlane(point, normal)`.
- Operators: `sdfUnion(...fns)`, `sdfSmoothUnion(a, b, k)`, `sdfSmoothIntersect(a, b, k)`, `sdfSmoothSubtract(a, b, k)`, `sdfOffset(fn, offset)`, `sdfOnion(fn, thickness)`, `sdfMirrorX(fn)`, `sdfDisplace(fn, amount | sdf)`, `sdfTransform(fn, transform)`.
- `sdfMesh(sdf, { min, max, resolution?, iso?, project? })` — `resolution` is cells along the longest axis (`>= 4`, default 48) or `[nx, ny, nz]` (`2..256` per axis); grids are capped at 3M sample points. Output is indexed, smooth-shaded, with SDF-gradient normals and box-projected UVs in metres.

## Characters, garments and gear kits

```ts
import {
  humanoidBase, humanoidLandmarks, bodyRegionMask, garmentShell,
  tacticalVest, materialPreset, part,
} from "tideforge";

const palette = { fabric: materialPreset("nylon", { color: "#65563d" }) };
const base = humanoidBase({ pose: { torso: [0.1, 0.15, 0], handR: { wrist: [0.2, 1.1, 0.1], pole: [0.5, -0.3, -0.4] } } });
const lm = base.landmarks;
const jacket = garmentShell(base.body, {
  offset: 0.013, thickness: 0.006,
  keep: bodyRegionMask(lm, { sleeves: 0.88 }),
  folds: { amplitude: 0.0036, frequency: 17, seed: 5 },
});
const vest = tacticalVest({ magPouches: 3, molleRows: 4 }).map((p) => part(`vest_${p.name}`, p.geometry, "fabric"));
```

- `humanoidLandmarks({ height?, armAngle?, pose? })` — canonical 1.8 m figure facing +Z (R = +X, L = -X); returns joints (`head`, `neckBase`, `pelvis`, `shoulderR/L`, `elbowR/L`, `wristR/L`, `hipR/L`, `kneeR/L`, `ankleR/L`, …) and attachment `frames` (`torso`, `head`, `handR/L`, `footR/L`, `thighR/L`, `kneeR/L`; each `{ pos, quat }`). `height` 0.4–3.5 m (default 1.8), `armAngle` 0–π/2 (default 0.72, A-pose).
- `humanoidBase({ resolution?, headResolution?, handResolution?, footResolution?, hairResolution?, beard?, height?, armAngle?, pose? })` — SDF-sculpted posed world-space geometries `{ landmarks, head, body, hands, feet, eyes, irises, pupils, brows, hair, beard? }`. `pose` takes `torso`, `head`, FK `shoulderR/L`/`elbowR/L`/`wristR/L`, IK `handR/L: { wrist, pole?, wristEuler? }` (overrides FK for that arm), legs `hipR/L`/`kneeR/L`/`ankleR/L`, `root`. `applyPoseFrame(frame, p)`, `quatFromBasis(x, y, z)`, `quatFromTo(from, to)`, `quatAxisAngle(axis, angle)` help place items on frames.
- Garments: `garmentShell(base, { offset?, thickness?, keep?, folds? })` offsets cloth along normals, cuts with a predicate, optionally solidifies with rim thickness; `bodyRegionMask(lm, { torso?, torsoHem?, sleeves?: number | false, legs?: number | false, excludeHead? })` follows the posed skeleton. Also `garmentTube({ profile: [{ y, rx, rz, cx?, cz? }], segments?, arcStart?, arcLength?, folds?, thickness?, capTop?, capBottom? })`, `garmentProfile(y0, y1, steps, radius, center?)`, `clothPanel({ width, height, segments?, taper?, curveRadius?, drape?, folds?, thickness?, origin? })`, `collar({ center?, rx?, rz?, height?, flare?, gap?, segments?, thickness?, folds? })`, `foldDisplacement(p, { amplitude?, frequency?, seed?, axis?, noise?, mask? })`.
- Gear: `strap(points, opts?)`, `buckle(opts?)`, `zipper(points, opts?)`, `molleWebbing({ width, rows, columns?, ... })` return `Geometry`; kit builders return `KitPiece[]` (`{ name, geometry, material? }`): `magPouch`, `tacticalVest`, `tacticalBelt`, `helmet`, `backpack`, `rifle({ optic?: "holo" | "scope" | "iron", suppressor?, backupSights? })`, `kneePad`, `singleBoot`, `boots`. Kit `material` hints are palette keys (`fabric`, `polymer`, `gunmetal`, `leather`, `rubber`, `glass`, …); map them to your own palette entries.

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

## Humanoid rig, animation clips and variations

```ts
import { defineAsset, humanoidLandmarks, humanoidBase, humanoidRig, humanoidClip, part } from "tideforge";

const base = humanoidBase({ pose: { torso: [0.1, 0.15, 0], handR: { wrist: [0.2, 1.1, 0.1] } } });
export default defineAsset({
  name: "operator",
  palette: { skin: { color: "#a97e60" } },
  rig: humanoidRig(base.landmarks),
  animations: [humanoidClip("idle"), humanoidClip("aim", { amplitude: 0.7 }), humanoidClip("walk")],
  build: () => [part("body", base.body, "skin", {}, { skin: true })],
});
```

- `humanoidRig(lm, { root?, arms?, legs? })` — 18-bone rig from `humanoidLandmarks()` (rest pose = landmarks, so it works for the A-pose or any solved dynamic pose): `root, pelvis, spine, chest, neck, head, upperArmR/L, forearmR/L, handR/L, thighR/L, shinR/L, footR/L`. `root: false` drops the root bone, `arms: false` / `legs: false` trim those chains. Pair with `{ skin: true }` for automatic weights.
- `humanoidClip(kind: "idle" | "aim" | "walk", { duration?, amplitude? })` — ready-made looping `AnimationSpec`; default durations idle 2.4 s, aim 1.8 s, walk 1.0 s; `amplitude` default 1 (`>= 0`) scales motion. Rotation keys are additive Euler deltas on the rest pose; `walk` also adds a pelvis translation bob.
- Top-level `animations: AnimationSpec[]` in `defineAsset` requires a `rig`. `AnimationSpec = { name, duration, loop?, tracks: [{ bone, path?: "rotation" | "translation", keys: [{ t, rot?, pos? }] }] }`: unique clip names, duration `> 0` seconds, non-empty tracks/keys, ascending key times within `0..duration`, existing bone names, and only `rotation` (Euler XYZ radians additive delta) or `translation` (metres) tracks.
- Clips export in glTF/GLB as `animations` with LINEAR samplers targeting rig bone nodes (rotation VEC4 quaternions, translation VEC3). Preview renders show the rest pose or the `rig.pose` override, not animated playback; `loop` is clip metadata, not a glTF field.
- `sampleClip(clip, time)` returns `Record<bone, Vec3>` rotation deltas (time clamped to `0..duration`, linear interpolation, translation tracks ignored); `samplePoseClip(clip, time)` returns `HumanoidPose` field deltas (`upperArmR→shoulderR`, `thighR→hipR`, `spine`/`chest→torso`, …) for `humanoidLandmarks({ pose: { ...basePose, ...deltas } })`. `applyClipPose(rig, clip, time)` returns a copy of the rig with those solver pose fields merged into `pose`; merge that `pose` into `humanoidLandmarks({ pose: { ...basePose, ...applied.pose } })` rather than assigning it directly as asset `rig` (asset `rig.pose` is keyed by bone names).
- `seededRandom(seed)` returns a deterministic mulberry32 `() => 0..1`. `humanoidVariation(seed, { base?, amplitude?, heightRange? })` returns `{ name: "variant_<seed>", seed, height, pose, palette: { skin, cloth, gear } }`: jittered pose (`amplitude` 0..1, default 0.35), height around the 1.8 m baseline (`heightRange` default `[0.94, 1.06]`) and suggested hex colours for `humanoidLandmarks({ height })` / palette picks.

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

`{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?, maps?, mapSize?, baked? }`

- Texture kinds: `"wood" | "metal" | "fabric" | "stone" | "brick" | "concrete" | "rust" | "leather" | "paint" | "skin" | "nylon" | "ripstop" | "denim" | "rubber" | "camo" | "checker"` (`checker` is for diagnostics).
- Material presets: `materialPreset(name, overrides?)` returns a fresh ready-to-use material; names are `skin`, `skinDark`, `nylon`, `ripstop`, `camo` (multi-zone woodland albedo from `camo` albedo map), `denim`, `leather`, `leatherBlack`, `rubber`, `polymer`, `gunmetal`, `steel`, `brass`, `wornMetal`, `glass`, `canvas`, `mud`. `MATERIAL_PRESETS` / `MATERIAL_PRESET_NAMES` expose the library; presets resolve and dedupe like inline palette objects.
- `texture`: legacy 128×128 embedded greyscale albedo PNG multiplied by the material color, sampled on authored UVs (1 UV unit = 1 m; `TEXCOORD_0` is exported for every mesh).
- `maps: { albedo?: kind, normal?: kind, orm?: kind, normalScale?: number }`: opt into generated PBR maps, size from `mapSize` `256 | 512 | 1024 | 2048` (default 256); `normalScale` must be `≥ 0` (default 1). If both `texture` and `maps.albedo` are set, `maps.albedo` wins.
  - `albedo` → `baseColorTexture`: deterministic monochrome pattern multiplied by the material color (`camo` is the exception: its albedo map carries four woodland colour zones).
  - `normal` → `normalTexture` (tangent space, OpenGL/glTF +Y-up green, `normalScale`); meshes for normal-mapped materials export `TANGENT` (`VEC4`) alongside `TEXCOORD_0`.
  - `orm` → one packed texture used as both `occlusionTexture` and `metallicRoughnessTexture` (R ambient occlusion, G roughness, B metallic); `metallicFactor`/`roughnessFactor` are set to 1 when ORM is present. ORM is not applied to the legacy `texture`-only path.
  - PNGs are embedded in GLB/glTF and written as sidecar PNGs for `obj` export (`vt` coords, `f v/vt/vn`, MTL `map_Kd`/`norm`/`map_Pr`). Textures are deduplicated per kind + channel + size, so reusing kinds keeps files small.
- `baked: { size, albedo?, normal?, orm? }`: pre-baked RGBA maps (from `bakeMaps()`) that win per channel over `maps`/`texture` in GLB/glTF, OBJ sidecars and previews.
- Palette entries are referenced by key from `part(...)`; unused palette keys are reported by `inspect` (`TF042`).
- Alpha (`alpha < 1`, exported as `BLEND`) is for glass/water/fx only; pair with `doubleSided: true` for glass. Emissive materials use `emissive` + `emissiveStrength` (0.5–1.5).

## Auto-UV, baking, LODs and collision

```ts
import { unwrapAtlas, bakeMaps, lodChain, collisionProxy, decimateGeometry } from "tideforge";

const low = unwrapAtlas(decimateGeometry(high, { ratio: 0.35 }), { size: 512, padding: 4 }).geometry;
const bake = bakeMaps(low, high, {
  size: 512, padding: 4, cage: 0.012, aoSamples: 6,
  color: "#262b30", pattern: "metal", roughness: 0.5, metallic: 0.28,
});
// palette entry: shell: { color: "#ffffff", baked: bake } → part("shell", low, "shell")
const lods = lodChain(high, { ratios: [0.5, 0.25] }); // [source, lod1, lod2]
const proxy = collisionProxy(high, "capsule");        // "hull" | "box" | "sphere" | "capsule"
```

- `unwrapAtlas(g, { size?, padding? })` — 6-way box-projection charts at true metric scale packed into one non-overlapping atlas; `size` power of two 64–4096 (default 512), `padding` 0–64 px (default 4). Returns `{ geometry, atlasSize, charts, occupancy, texelDensity }`; the geometry has duplicated seam vertices, packed `0..1` UVs and tangents.
- `bakeMaps(low, high, opts?)` — deterministic high→low bake; `low` needs `0..1` UVs (run `unwrapAtlas` first). Options: `size` 256|512|1024|2048 (default 256), `padding` 0–32 (default 4), `cage` half cage height in metres (default 0.02), `aoSamples` 0–64 (default 6; 0 disables AO), `aoDistance` metres (default 0.2), `color` base sRGB colour (default `"#8a8a8a"`), `pattern` TextureKind, `patternScale` tiles/m (default 6), `patternStrength` 0–1 (default 0.35), `roughness` (default 0.7), `metallic` (default 0), `detail(p, n, lowP, lowN) => [r, g, b]` (0–255). Returns raw RGBA arrays `{ size, albedo, normal, orm, coverage, hitRate }` (sRGB albedo, OpenGL +Y normal, glTF ORM). `bakedPng(baked, "albedo" | "normal" | "orm")` encodes one channel to PNG; `buildBvh(g)` / `raycastBvh(bvh, origin, dir, tMax?)` expose the raycasts used by baking.
- `lodChain(g, { ratios?, minTriangles? })` — returns `[source, lod1, lod2, …]` decimated to `ratios` of source triangles (each in `(0, 1)`, default `[0.5, 0.25]`), floored at `minTriangles` (default 64); non-shrinking steps are skipped.
- `convexHull(points | geometry, { tolerance?, maxPoints? })` — flat-shaded indexed convex hull with UVs and tangents (needs ≥ 4 non-coplanar points; `maxPoints` default 400). `collisionProxy(geometry, shape = "hull")` builds a bounding `hull`, `box`, `sphere` or upright `capsule` solid proxy.
- Preview naming rule: parts under a group named `lod`/`lods`/`collision` or named `*_lodN` / `col_*` stay in the GLB but are skipped by CPU previews. Baked maps wire albedo → `baseColorTexture`, normal → `normalTexture` (with tangents), ORM → `occlusionTexture` + `metallicRoughnessTexture`.

## Views and cameras

`views: { name: { eye: [x,y,z], target: [x,y,z], fov? } }` — world-space camera presets (eye ≠ target, `fov` 1–179, default 45).

- Listed in `manifest.views`.
- Exported as glTF `cameras` + scene nodes `view_<name>` (validated by `inspect`).
- Rendered by `tideforge view --camera <name>` → `view_<name>.png`.

## Budgets

Code default: 40,000 tris / 2,000,000 GLB bytes / 400 parts. Set an explicit `budget` in every recipe and add `maxDimension` to cap size. Optional `textureCount` and `textureBytes` caps enable the `texture-budget` check (gremlin `TF048`) when set. Typical realistic assets use **15–30k tris / 0.6–1.2 MB / 80–150 parts**; simple props can stay lower (5–10k tris). A realistic nearby asset should not exceed the 40k/2 MB defaults without a deliberate reason.

## Honest limits

- Textures and PBR maps are procedurally generated by Tideforge and deterministic across runtimes, or baked in code from your own geometry via `bakeMaps()`; recipes still cannot load external image files. UVs come from the primitives, UV helpers, shape ops or custom geometry; `unwrapAtlas()` adds a generated 6-way box-projection unwrap for baking, not a seam/relax UV editor.
- Rigging covers rest-pose skeletons, auto/rigid skin weights, glTF skins and glTF rotation/translation animation clips (`humanoidClip` idle/aim/walk or custom `animations`); there are no morph targets, scale tracks, animation state machines/blending or runtime playback. Previews show the rest pose or `rig.pose` override, not animation playback.
- LODs (`lodChain`) and collision proxies (`collisionProxy`) are generated geometry exported in the GLB under your naming; there is no automatic impostor/billboard LOD, physics-engine integration, mesh/texture compression (Draco/KTX2) or adaptive tessellation. There is no level/environment authoring or explorable scene system.
- The character layer is a code-driven humanoid toolkit (SDF base, FK/IK posing, garment/gear generators), not a general sculpting suite; `humanoidRig()` targets the built-in landmark skeleton and its clips target those 18 bones.
- The preview renderer uses a fixed studio rig (three lights, hemisphere ambient, fake environment reflection, SSAO, soft ground shadow); it does not use the recipe texture as an HDRI or render global illumination.
- Final photorealism depends on recipe quality and the engine's lighting; the GLB is standard glTF 2.0 metallic-roughness PBR with UVs/tangents and works in Blender, Godot, three.js and other PBR viewers.

## Full reference

The front-door `tideforge` skill (`tideforge skill tideforge`) covers the fast path and API cheat sheet; the `tideforge-recipe`, `tideforge-materials` and `tideforge-reference` helpers and the MCP tool `tideforge_api` add full menus, palettes and examples.
