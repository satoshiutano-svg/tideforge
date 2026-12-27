// Lighthouse — tapered banded tower on a stone caisson, gallery + glazed lantern, domed cap.
// REFERENCE lighthouse (assumed: false — built from 6 downloaded photos, ref1..ref6)
// silhouette: tall tapered conical tower (base:height ~1:3.4) standing on a low rock/stone
//   caisson; cantilevered gallery deck with iron baluster railing; glazed lantern cage with
//   vertical mullions; shallow domed cap with ball finial + lightning rod.
// size: ~7.6 m base diameter x 20.9 m tall (tower dia 4.3 m at base -> 2.5 m at gallery)
// materials: painted masonry tower (paint), weathered iron (metal), stone caisson + boulders,
//   concrete plinth/deck, painted wood door, glass lantern + window panes, warm emissive lens.
// palette: #e9e5db towerWhite, #a3312a towerRed, #23262b iron, #6d695f stone, #9b968b concrete,
//   #4a3626 doorWood, #1a2430 glass, #ffd0a0 lamp
// signature: white/red banded taper + gallery railing + red domed lantern (ref1 / ref6);
//   vertical window column and arched base door (ref2 / ref3 / ref4).
import {
  defineAsset, group, part, box, cylinder, cone, sphere, torus, lathe,
  transformGeometry, mergeGeometries,
  type Geometry, type SceneChild,
} from "tideforge";

// --- helpers -------------------------------------------------------------------------------
const offset = (g: Geometry, dx: number, dy: number, dz: number): Geometry => {
  const p = new Float32Array(g.positions.length);
  for (let k = 0; k < g.positions.length; k += 3) {
    p[k] = g.positions[k] + dx;
    p[k + 1] = g.positions[k + 1] + dy;
    p[k + 2] = g.positions[k + 2] + dz;
  }
  return { positions: p, normals: g.normals, indices: g.indices };
};

// --- tower profile -------------------------------------------------------------------------
const T_BASE = 1.8, T_TOP = 16.4, R_BASE = 2.16, R_TOP = 1.25;
const rAt = (y: number) => R_BASE + (R_TOP - R_BASE) * (y - T_BASE) / (T_TOP - T_BASE);

const band = (y0: number, y1: number) =>
  lathe({ profile: [[rAt(y0), 0], [rAt(y1), y1 - y0]], segments: 28 });

// --- gallery railing (36 balusters merged) -------------------------------------------------
const RB = 1.7, BALUSTERS: Geometry[] = [];
for (let i = 0; i < 36; i++) {
  const a = (i / 36) * Math.PI * 2;
  BALUSTERS.push(offset(cylinder({ radius: 0.028, height: 0.92, segments: 6 }), Math.sin(a) * RB, 0, Math.cos(a) * RB));
}
const balusters = mergeGeometries(BALUSTERS);

// --- gallery corbels (10 brackets merged) --------------------------------------------------
const CORBELS: Geometry[] = [];
for (let i = 0; i < 10; i++) {
  const a = ((i + 0.5) / 10) * Math.PI * 2;
  const g = transformGeometry(box({ size: [0.26, 0.42, 0.3], bevel: 0.03 }), { rot: [0, a, 0] });
  CORBELS.push(offset(g, Math.sin(a) * 1.37, 0, Math.cos(a) * 1.37));
}
const corbels = mergeGeometries(CORBELS);

// --- lantern mullions (10 bars merged) -----------------------------------------------------
const RM = 1.1, MULLIONS: Geometry[] = [];
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2;
  MULLIONS.push(offset(cylinder({ radius: 0.05, height: 1.6, segments: 8 }), Math.sin(a) * RM, 0, Math.cos(a) * RM));
}
const mullions = mergeGeometries(MULLIONS);

// --- windows: frames, panes and sills merged by material ------------------------------------
const FRAMES: Geometry[] = [];
const PANES: Geometry[] = [];
const SILLS: Geometry[] = [];
const addWindow = (y: number, az: number) => {
  const R = rAt(y) + 0.02;
  const cx = Math.sin(az) * R, cz = Math.cos(az) * R;
  const put = (dst: Geometry[], g: Geometry) => {
    const r = transformGeometry(g, { rot: [0, az, 0] });
    dst.push(offset(r, cx, y, cz));
  };
  // 4-bar frame ring (0.58 x 0.88 outer, 0.09 thick bars)
  put(FRAMES, offset(box({ size: [0.09, 0.88, 0.3], bevel: 0.02 }), -0.245, 0, 0));
  put(FRAMES, offset(box({ size: [0.09, 0.88, 0.3], bevel: 0.02 }), 0.245, 0, 0));
  put(FRAMES, offset(box({ size: [0.58, 0.09, 0.3], bevel: 0.02 }), 0, 0.395, 0));
  put(FRAMES, offset(box({ size: [0.58, 0.09, 0.3], bevel: 0.02 }), 0, -0.395, 0));
  // pane recessed 0.07 behind the frame front
  put(PANES, offset(box({ size: [0.42, 0.72, 0.16], bevel: 0 }), 0, 0, 0));
  // stone sill
  put(SILLS, offset(box({ size: [0.72, 0.07, 0.36], bevel: 0.015 }), 0, -0.5, 0.02));
};
for (const y of [4.4, 7.4, 10.4, 13.3]) addWindow(y, 0);
for (const y of [7.4, 10.4]) { addWindow(y, Math.PI / 2); addWindow(y, -Math.PI / 2); }

const windowFrames = mergeGeometries(FRAMES);
const windowPanes = mergeGeometries(PANES);
const windowSills = mergeGeometries(SILLS);

// --- rugged angular shore rocks around the caisson (beveled blocks, merged) -----------------
const BOULDERS: Geometry[] = [];
const ROCK_SPECS: Array<[number, number, number, number, number, number]> = [
  // angle, radius, w, h, d, rotY offset
  [0.30, 2.85, 1.5, 0.9, 1.2, 0.3], [0.95, 2.95, 1.2, 0.7, 1.3, -0.5],
  [1.55, 2.80, 1.4, 1.0, 1.1, 0.8], [2.20, 2.95, 1.3, 0.75, 1.25, -0.2],
  [2.85, 2.85, 1.45, 0.95, 1.15, 0.6], [3.45, 2.95, 1.2, 0.7, 1.3, -0.7],
  [4.10, 2.80, 1.4, 1.0, 1.1, 0.2], [4.75, 2.90, 1.25, 0.8, 1.2, -0.4],
  [5.40, 2.85, 1.5, 0.9, 1.2, 0.5], [6.00, 2.95, 1.2, 0.72, 1.25, -0.3],
];
for (const [a, r, w, h, d, ry] of ROCK_SPECS) {
  const g = transformGeometry(
    box({ size: [w, h, d], bevel: Math.min(w, h, d) * 0.22 }),
    { rot: [0, a + ry, 0] },
  );
  BOULDERS.push(offset(g, Math.sin(a) * r, h * 0.5, Math.cos(a) * r));
}
const boulders = mergeGeometries(BOULDERS);

// --- door ironwork (hinges + knob merged) ----------------------------------------------------
const doorIron = mergeGeometries([
  offset(box({ size: [0.07, 0.18, 0.06], bevel: 0.01 }), -0.38, 2.45, 2.23),
  offset(box({ size: [0.07, 0.18, 0.06], bevel: 0.01 }), -0.38, 3.25, 2.23),
  offset(sphere({ radius: 0.06, widthSegments: 10, heightSegments: 8 }), 0.28, 2.9, 2.25),
]);
// door surround (2 posts + lintel merged)
const doorSurround = mergeGeometries([
  offset(box({ size: [0.16, 2.05, 0.32], bevel: 0.022 }), -0.56, 2.825, 2.08),
  offset(box({ size: [0.16, 2.05, 0.32], bevel: 0.022 }), 0.56, 2.825, 2.08),
  offset(box({ size: [1.28, 0.18, 0.36], bevel: 0.025 }), 0, 3.8, 2.08),
]);

// --- lamp lens profile ------------------------------------------------------------------------
const LENS: Array<[number, number]> = [
  [0, 0], [0.5, 0], [0.62, 0.16], [0.66, 0.5], [0.62, 0.82], [0.48, 1.04], [0.25, 1.14], [0, 1.16],
];
const DOME: Array<[number, number]> = [
  [1.32, 0], [1.3, 0.12], [1.22, 0.3], [1.05, 0.5], [0.8, 0.68], [0.5, 0.82], [0.22, 0.9], [0, 0.93],
];

const domeMat = { color: "#8e2f27", roughness: 0.42, metallic: 0.3, texture: "metal" as const };
const algaeMat = { color: "#3f473c", roughness: 0.88, metallic: 0.0, texture: "stone" as const };
const lanternGlass = {
  color: "#e8a23c", roughness: 0.15, metallic: 0.0, alpha: 0.55, doubleSided: true,
  emissive: "#ff9d2e", emissiveStrength: 0.55,
};

// --- gallery deck bolt heads (12, merged) ---------------------------------------------------
const BOLTS: Geometry[] = [];
for (let i = 0; i < 12; i++) {
  const a = ((i + 0.5) / 12) * Math.PI * 2;
  BOLTS.push(offset(
    sphere({ radius: 0.048, widthSegments: 8, heightSegments: 6 }),
    Math.sin(a) * 1.7, 0, Math.cos(a) * 1.7,
  ));
}
const deckBolts = mergeGeometries(BOLTS);

export default defineAsset({
  name: "lighthouse",
  title: "Harbour Lighthouse",
  description:
    "Tapered white-and-red banded lighthouse on a stone caisson: cantilevered gallery with iron railing, glazed lantern cage, warm Fresnel lens and a red domed cap with finial and lightning rod.",
  units: "meters",
  background: "#18202a",
  palette: {
    towerWhite: { color: "#e6e1d5", roughness: 0.72, metallic: 0.02, texture: "paint" },
    towerRed: { color: "#8e2f28", roughness: 0.62, metallic: 0.03, texture: "paint" },
    iron: { color: "#23262b", roughness: 0.46, metallic: 0.88, texture: "metal" },
    stone: { color: "#5c5950", roughness: 0.92, metallic: 0.0, texture: "stone" },
    concrete: { color: "#9b968b", roughness: 0.86, metallic: 0.0, texture: "concrete" },
    doorWood: { color: "#5a412c", roughness: 0.76, metallic: 0.02, texture: "wood" },
    glass: { color: "#1a2430", roughness: 0.08, metallic: 0.0, alpha: 0.38, doubleSided: true },
    lamp: { color: "#ffc070", roughness: 0.25, metallic: 0.0, emissive: "#ff8c1a", emissiveStrength: 0.85 },
  },
  budget: { triangles: 35000, bytes: 1_500_000, parts: 140, maxDimension: 30 },
  views: {
    hero: { eye: [27, 13, 30], target: [0, 9.5, 0], fov: 32 },
    closeup: { eye: [9, 15.8, 10.5], target: [0, 16.6, 0], fov: 32 },
    low: { eye: [12, 2.4, 16], target: [0, 6, 0], fov: 34 },
  },
  build: () => {
    const children: SceneChild[] = [
      // --- foundation ---
      part("rock_caisson", cylinder({ radiusBottom: 3.3, radiusTop: 3.0, height: 1.0, segments: 14 }), "stone", { pos: [0, 0.5, 0] }),
      part("rock_boulders", boulders, "stone"),
      part("tide_weed_low", torus({ radius: 3.12, tube: 0.17, radialSegments: 8, tubularSegments: 28 }), algaeMat, { pos: [0, 0.36, 0] }),
      part("tide_weed_high", torus({ radius: 3.0, tube: 0.11, radialSegments: 8, tubularSegments: 28 }), algaeMat, { pos: [0, 0.78, 0] }),
      part("base_collar", torus({ radius: 2.78, tube: 0.13, radialSegments: 8, tubularSegments: 28 }), "concrete", { pos: [0, 1.0, 0] }),
      part("plinth", cylinder({ radiusBottom: 2.62, radiusTop: 2.54, height: 0.8, segments: 24 }), "concrete", { pos: [0, 1.4, 0] }),

      // --- tower bands ---
      part("tower_band_white_1", band(1.8, 5.3), "towerWhite", { pos: [0, 1.8, 0] }),
      part("tower_band_red_1", band(5.3, 8.8), "towerRed", { pos: [0, 5.3, 0] }),
      part("tower_band_white_2", band(8.8, 12.3), "towerWhite", { pos: [0, 8.8, 0] }),
      part("tower_band_red_2", band(12.3, 14.9), "towerRed", { pos: [0, 12.3, 0] }),
      part("tower_band_white_3", band(14.9, 16.4), "towerWhite", { pos: [0, 14.9, 0] }),
      part("belt_course_low", torus({ radius: rAt(5.3) + 0.02, tube: 0.05, radialSegments: 6, tubularSegments: 28 }), "concrete", { pos: [0, 5.3, 0] }),
      part("belt_course_high", torus({ radius: rAt(12.3) + 0.02, tube: 0.05, radialSegments: 6, tubularSegments: 28 }), "concrete", { pos: [0, 12.3, 0] }),

      // --- windows ---
      part("window_frames", windowFrames, "towerWhite"),
      part("window_panes", windowPanes, "glass"),
      part("window_sills", windowSills, "concrete"),

      // --- entrance ---
      part("door_surround", doorSurround, "towerWhite"),
      part("door_leaf", box({ size: [0.84, 1.7, 0.16], bevel: 0.025 }), "doorWood", { pos: [0, 2.85, 2.15] }),
      part("door_ironwork", doorIron, "iron"),
      part("door_step", box({ size: [1.5, 0.2, 0.6], bevel: 0.03 }), "stone", { pos: [0, 1.9, 2.3] }),
      part("entrance_bracket", box({ size: [0.07, 0.07, 0.5], bevel: 0.012 }), "iron", { pos: [0, 4.35, 2.24] }),
      part("entrance_lamp", sphere({ radius: 0.11, widthSegments: 12, heightSegments: 8 }), "lamp", { pos: [0, 4.26, 2.4] }),

      // --- gallery ---
      part("gallery_cornice", torus({ radius: 1.62, tube: 0.09, radialSegments: 8, tubularSegments: 28 }), "concrete", { pos: [0, 16.4, 0] }),
      part("gallery_corbels", corbels, "iron", { pos: [0, 16.12, 0] }),
      part("gallery_deck", cylinder({ radius: 1.8, height: 0.22, segments: 24 }), "concrete", { pos: [0, 16.51, 0] }),
      part("gallery_bolts", deckBolts, "iron", { pos: [0, 16.63, 0] }),
      part("rail_bottom", torus({ radius: 1.7, tube: 0.03, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 16.72, 0] }),
      part("rail_mid", torus({ radius: 1.7, tube: 0.022, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 17.15, 0] }),
      part("rail_top", torus({ radius: 1.7, tube: 0.035, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 17.62, 0] }),
      part("gallery_balusters", balusters, "iron", { pos: [0, 17.18, 0] }),

      // --- lantern ---
      part("lantern_base", cylinder({ radiusTop: 1.16, radiusBottom: 1.22, height: 0.3, segments: 24 }), "iron", { pos: [0, 16.77, 0] }),
      part("lantern_glass", cylinder({ radius: 1.1, height: 1.6, segments: 24, cap: false }), lanternGlass, { pos: [0, 17.72, 0] }),
      part("lantern_mullions", mullions, "iron", { pos: [0, 17.72, 0] }),
      part("lantern_ring_bottom", torus({ radius: 1.1, tube: 0.055, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 16.92, 0] }),
      part("lantern_ring_mid", torus({ radius: 1.1, tube: 0.03, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 17.72, 0] }),
      part("lantern_ring_top", torus({ radius: 1.1, tube: 0.055, radialSegments: 8, tubularSegments: 28 }), "iron", { pos: [0, 18.52, 0] }),

      // --- lamp ---
      part("lens_pedestal", cylinder({ radius: 0.6, height: 0.18, segments: 16 }), "iron", { pos: [0, 17.06, 0] }),
      part("fresnel_lens", lathe({ profile: LENS, segments: 20 }), "lamp", { pos: [0, 17.15, 0] }),

      // --- dome + finial ---
      part("dome_lip", torus({ radius: 1.32, tube: 0.06, radialSegments: 8, tubularSegments: 28 }), domeMat, { pos: [0, 18.52, 0] }),
      part("lantern_dome", lathe({ profile: DOME, segments: 24 }), domeMat, { pos: [0, 18.52, 0] }),
      part("finial_ball", sphere({ radius: 0.2, widthSegments: 14, heightSegments: 10 }), "iron", { pos: [0, 19.6, 0] }),
      part("finial_spire", cone({ radius: 0.09, height: 0.45, segments: 12 }), domeMat, { pos: [0, 19.9, 0] }),
      part("lightning_rod", cylinder({ radius: 0.018, height: 0.8, segments: 6 }), "iron", { pos: [0, 20.5, 0] }),
    ];
    return [group("lighthouse_root", children)];
  },
});
