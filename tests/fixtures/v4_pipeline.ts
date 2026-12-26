// Parity fixture for the v0.4 pipeline APIs: SDF sculpt, garment shell, humanoid
// rig + clips, auto-unwrap + high→low bake, baked material, LOD chain and
// collision proxies. Kept small on purpose so the QuickJS tiny binary can run it.
import {
  defineAsset, group, part, box, sphere, transformGeometry, mergeGeometries,
  sdSphere, sdBox, sdfSmoothUnion, sdfMesh,
  humanoidBase, garmentShell, bodyRegionMask, humanoidRig, humanoidClip,
  decimateGeometry, unwrapAtlas, bakeMaps, lodChain, collisionProxy,
  type Geometry, type SceneChild,
} from "tideforge";

// SDF blob: smooth union of sphere + rounded box, low grid for QuickJS speed.
const BLOB = sdfMesh(
  sdfSmoothUnion(sdSphere([0, 0.24, 0], 0.11), sdBox([0, 0.40, 0], [0.07, 0.045, 0.07], { round: 0.02 }), 0.03),
  { min: [-0.16, 0.10, -0.14], max: [0.16, 0.49, 0.14], resolution: 14 },
);

// Bake source: a sphere + bevelled box, decimated + atlas-unwrapped for the low mesh.
const HIGH = mergeGeometries([
  sphere({ radius: 0.075, widthSegments: 20, heightSegments: 14 }),
  transformGeometry(box({ size: [0.07, 0.06, 0.07], bevel: 0.01 }), { pos: [0, -0.08, 0] }),
]);
const ATLAS = unwrapAtlas(decimateGeometry(HIGH, { ratio: 0.16 }), { size: 256, padding: 4 });
const BAKE = bakeMaps(ATLAS.geometry, HIGH, {
  size: 256, padding: 3, cage: 0.015, aoSamples: 2, aoDistance: 0.08,
  color: "#3a4a3f", pattern: "fabric", patternScale: 8, patternStrength: 0.25, roughness: 0.62, metallic: 0.05,
});

// Low-res SDF mannequin (default 104 would be far too heavy in interpreted QuickJS).
const BASE = humanoidBase({ resolution: 22, headResolution: 14, handResolution: 10, footResolution: 10 });
const RIG = humanoidRig(BASE.landmarks);
const JACKET = garmentShell(BASE.body, {
  offset: 0.011, thickness: 0.004,
  keep: bodyRegionMask(BASE.landmarks, { torsoHem: 0.08, sleeves: 0.55, legs: false, excludeHead: 0.15 }),
  folds: { amplitude: 0.002, frequency: 20, axis: "y", seed: 3, noise: 0.2 },
});
const LODS = lodChain(BASE.body, { ratios: [0.5, 0.25], minTriangles: 24 });

export default defineAsset({
  name: "v4_pipeline",
  title: "v4 pipeline parity fixture",
  description: "Small v0.4 pipeline parity asset: SDF sculpt, garment shell, humanoid rig + clips, unwrap + bake, LODs and collision proxies.",
  units: "meters",
  background: "#13161a",
  palette: {
    skin: { color: "#a97e60", roughness: 0.62, metallic: 0 },
    cloth: { color: "#4c5840", roughness: 0.8, metallic: 0, maps: { albedo: "ripstop", normal: "ripstop", orm: "ripstop" }, mapSize: 256 },
    sculpt: { color: "#7a7f86", roughness: 0.55, metallic: 0.2 },
    baked: {
      color: "#ffffff", roughness: 0.55, metallic: 0.1,
      baked: { size: BAKE.size, albedo: BAKE.albedo, normal: BAKE.normal, orm: BAKE.orm },
    },
    dark: { color: "#050607", roughness: 0.92, metallic: 0 },
  },
  budget: { triangles: 120000, bytes: 4_000_000, parts: 80, maxDimension: 3, textureCount: 20, textureBytes: 2_500_000 },
  rig: RIG,
  animations: [
    humanoidClip("idle", { amplitude: 0.6 }),
    humanoidClip("aim", { amplitude: 0.5 }),
    humanoidClip("walk", { amplitude: 0.5 }),
  ],
  build: () => {
    const P = (name: string, geometry: Geometry, material: string): SceneChild => part(name, geometry, material, {}, { skin: true });
    return [
      group("character", [
        P("body", BASE.body, "skin"),
        P("head", BASE.head, "skin"),
        P("hands", BASE.hands, "skin"),
        P("feet", BASE.feet, "skin"),
        P("jacket", JACKET, "cloth"),
      ]),
      part("baked_shell", ATLAS.geometry, "baked", { pos: [0.48, 0.14, 0] }),
      part("sdf_blob", BLOB, "sculpt", { pos: [-0.42, 0, 0] }),
      group("lods", [
        part("body_lod1", LODS[1], "sculpt"),
        part("body_lod2", LODS[2], "sculpt"),
      ]),
      group("collision", [
        part("col_body", collisionProxy(BASE.body, "capsule"), "dark"),
        part("col_shell", collisionProxy(HIGH, "hull"), "dark"),
        part("col_blob", collisionProxy(BLOB, "box"), "dark"),
      ]),
    ];
  },
});
