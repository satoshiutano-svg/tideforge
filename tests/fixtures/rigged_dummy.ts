// Example: rigged burlap training dummy (1.8 m tall). Shows Wave 1 features:
// skeleton + auto/rigid skin weights, anchors, mirror/array shape ops, curve
// sweeps and a bent leather collar. Preview pose raises the right arm and turns
// the head; the exported GLB stays in rest pose.
import {
  defineAsset, group, part, anchor, box, cylinder, sphere, transformGeometry,
  mirrorGeometry, arrayGeometry, taperGeometry, bendGeometry, sweepCurve,
  type SceneChild,
} from "tideforge";

// Crossed timber feet: one bevelled bar arrayed twice with a 90° Y rotation.
const feet = arrayGeometry(box({ size: [0.72, 0.08, 0.1], bevel: 0.012 }), {
  count: 2,
  rotation: [0, Math.PI / 2, 0],
});

// Torso block tapered wider toward the shoulders.
const torso = transformGeometry(
  taperGeometry(box({ size: [0.46, 0.52, 0.26], bevel: 0.03 }), { axis: "y", amount: 1.18 }),
  { pos: [0, 1.12, 0] },
);

// Three rope wraps stacked with an array, sitting slightly proud of the taper.
const ropeBands = transformGeometry(
  arrayGeometry(box({ size: [0.535, 0.03, 0.315], bevel: 0.006 }), { count: 3, offset: [0, 0.11, 0] }),
  { pos: [0, 1.0, 0] },
);

// Shoulder cape: a flat leather strip bent downward at the ends (negative angle),
// then re-centred on x because the bend compresses the far end of the arc.
const collar = transformGeometry(
  bendGeometry(box({ size: [0.66, 0.045, 0.30], bevel: 0.01 }), { axis: "x", angle: -0.9 }),
  { pos: [0.043, 1.46, 0] },
);

// Right arm swept along a bent polyline, then mirrored to the left side.
const armRight = sweepCurve(
  [[0.20, 1.34, 0], [0.34, 1.37, 0], [0.47, 1.29, 0.02], [0.52, 1.10, 0.03], [0.50, 0.92, 0.08]],
  { radius: 0.065, radialSegments: 8, taper: [1.05, 0.72] },
);
const arms = mirrorGeometry(armRight, "x");

// Stuffed mitts at the wrists, mirrored the same way.
const mittRight = transformGeometry(sphere({ radius: 0.078, widthSegments: 12, heightSegments: 8 }), {
  pos: [0.50, 0.865, 0.085],
  scale: [1, 1.12, 1],
});
const mitts = mirrorGeometry(mittRight, "x");

export default defineAsset({
  name: "rigged_dummy",
  title: "Rigged Training Dummy",
  description: "Burlap-and-timber training dummy with a 6-bone skeleton, skinned limbs, hand sockets and a preview pose.",
  units: "meters",
  background: "#141312",
  palette: {
    oak: { color: "#6e4a2c", roughness: 0.78, metallic: 0.02, texture: "wood" },
    burlap: { color: "#ad8a5c", roughness: 0.92, metallic: 0, texture: "fabric" },
    rope: { color: "#c9a86f", roughness: 0.88, metallic: 0, texture: "fabric" },
    leather: { color: "#4a2f1f", roughness: 0.6, metallic: 0.02, texture: "leather" },
    blindfold: { color: "#2a1c14", roughness: 0.55, metallic: 0.03, texture: "leather", doubleSided: true },
    iron: { color: "#3a3d40", roughness: 0.45, metallic: 0.85, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 400_000, parts: 24, maxDimension: 3 },
  views: {
    hero: { eye: [2.1, 1.6, 2.5], target: [0, 0.95, 0], fov: 32 },
    arms: { eye: [1.3, 1.35, 1.7], target: [0, 1.25, 0], fov: 34 },
  },
  rig: {
    bones: [
      { name: "root", pos: [0, 0, 0] },
      { name: "spine", parent: "root", pos: [0, 0.88, 0] },
      { name: "chest", parent: "spine", pos: [0, 1.18, 0] },
      { name: "arm_r", parent: "chest", pos: [0.34, 1.36, 0] },
      { name: "arm_l", parent: "chest", pos: [-0.34, 1.36, 0] },
      { name: "head", parent: "chest", pos: [0, 1.56, 0] },
    ],
    // Preview-only pose: right arm raised, head turned. GLB exports rest pose.
    pose: { arm_r: [0, 0, 0.38], head: [0, 0.35, 0] },
  },
  build: () => [
    group("dummy", [
      part("feet", feet, "oak", { pos: [0, 0.04, 0] }, { skin: ["root"] }),
      part("post", cylinder({ radius: 0.055, height: 0.80, segments: 14 }), "oak", { pos: [0, 0.48, 0] }, { skin: true }),
      part("torso", torso, "burlap", undefined, { skin: true }),
      part("waist_belt", box({ size: [0.50, 0.055, 0.285], bevel: 0.01 }), "leather", { pos: [0, 0.90, 0] }, { skin: ["spine"] }),
      part("rope_bands", ropeBands, "rope", undefined, { skin: true }),
      part("collar", collar, "leather", undefined, { skin: ["chest"] }),
      part("arms", arms, "burlap", undefined, { skin: true }),
      part("mitts", mitts, "rope", undefined, { skin: true }),
      part("neck", cylinder({ radius: 0.05, height: 0.10, segments: 12 }), "rope", { pos: [0, 1.43, 0] }, { skin: true }),
      part("head", sphere({ radius: 0.16, widthSegments: 16, heightSegments: 12 }), "burlap", { pos: [0, 1.61, 0], scale: [1, 1.06, 0.95] }, { skin: true }),
      part("blindfold", cylinder({ radius: 0.166, height: 0.05, segments: 18, cap: false }), "blindfold", { pos: [0, 1.63, 0] }),
      part("pike_hook", cylinder({ radius: 0.018, height: 0.14, segments: 8 }), "iron", { pos: [0, 1.82, 0] }, { skin: ["head"] }),
      anchor("hand_r", { pos: [0.50, 0.84, 0.085] }),
      anchor("hand_l", { pos: [-0.50, 0.84, 0.085] }),
      anchor("head_top", { pos: [0, 1.90, 0] }),
    ]),
  ],
});
