// Sloop hull — Tideforge proof asset.
// Rebuilt from Isla Calavera's procedural sloop_hull (src/lib/threeModels/ships.ts)
// using the original hull loft parameters and palette, with clean rigging,
// sheer-following cap rails and deck-grounded fittings.
//
//   node src/cli.ts build recipes/sloop_hull.ts

import {
  defineAsset,
  group,
  part,
  box,
  cylinder,
  cone,
  sphere,
  torus,
  lathe,
  loft,
  tube,
  flatFaces,
  mergeGeometries,
  transformGeometry,
  quatMultiply,
  quatFromEulerXYZ,
  TAU,
  type Geometry,
  type SceneChild,
  type Vec3,
} from "tideforge";

// ---------------------------------------------------------------------------
// Hull shape (same parameters as Isla's createLoftedHullGeometry)
// ---------------------------------------------------------------------------

const LENGTH = 12.6;
const BEAM = 4.1;
const DEPTH = 2.35;
const DRAFT = 1.05;
const STERN_WIDTH_RATIO = 0.72;
const BOW_SHARPNESS = 0.82;
const SHEER_LIFT = 0.95;
const STATIONS = 22;
const PROFILE_STEPS = 10;
const HALF_L = LENGTH / 2;
const HALF_B = BEAM / 2;

/** Deck sits this far below the sheer line. */
const DECK_DROP = 0.05;
/** Deck half-width as a fraction of the local half-beam. */
const DECK_INSET = 0.9;

function widthAt(t: number): number {
  if (t < 0.45) {
    const k = t / 0.45;
    return HALF_B * (STERN_WIDTH_RATIO + (1 - STERN_WIDTH_RATIO) * Math.sin(k * Math.PI * 0.5));
  }
  const k = (t - 0.45) / 0.55;
  return HALF_B * Math.pow(Math.max(0, Math.cos(k * Math.PI * 0.5)), BOW_SHARPNESS);
}

function sheerAt(t: number): number {
  const sternLift = Math.pow(Math.max(0, 1 - t * 2.1), 2) * SHEER_LIFT * 1.15;
  const bowLift = Math.pow(Math.max(0, (t - 0.45) / 0.55), 2) * SHEER_LIFT;
  return DEPTH - DRAFT + sternLift + bowLift;
}

function keelAt(t: number): number {
  const bowRise = Math.pow(Math.max(0, (t - 0.72) / 0.28), 2.1) * DEPTH * 0.68;
  const sternRise = Math.pow(Math.max(0, (0.12 - t) / 0.12), 1.8) * DEPTH * 0.25;
  return -DRAFT + bowRise + sternRise;
}

function tAtZ(z: number): number {
  return Math.min(1, Math.max(0, (z + HALF_L) / LENGTH));
}

function zAtT(t: number): number {
  return -HALF_L + t * LENGTH;
}

function halfBeamAtZ(z: number): number {
  return Math.max(0.04, widthAt(tAtZ(z)));
}

function sheerAtZ(z: number): number {
  return sheerAt(tAtZ(z));
}

function deckYAt(z: number): number {
  return sheerAtZ(z) - DECK_DROP;
}

/** Half-width of the outer hull skin at a given z and height y. */
function hullHalfWidthAt(z: number, y: number): number {
  const t = tAtZ(z);
  const wMax = Math.max(0.04, widthAt(t));
  const yTop = sheerAt(t);
  const yBot = keelAt(t);
  const rel = (y - yBot) / Math.max(1e-6, yTop - yBot);
  if (rel <= 0) return 0.02;
  if (rel >= 1) return wMax * 0.92;
  const a = Math.pow(rel, 1 / 1.85);
  const xFactor = Math.pow(a, 0.56) * (1 - 0.08 * Math.pow(Math.max(0, a - 0.75) / 0.25, 2));
  return wMax * xFactor;
}

/**
 * Closed hull cross-section at parameter t: port gunwale down around the
 * keel and up to starboard gunwale, closed through the inside of the sheer
 * so the loft caps cleanly while the closing strip stays hidden under the deck.
 */
function hullSection(t: number): Array<[number, number]> {
  const wMax = Math.max(0.04, widthAt(t));
  const yTop = sheerAt(t);
  const yBot = keelAt(t);
  const pts: Array<[number, number]> = [];
  const ringCount = PROFILE_STEPS * 2 + 1;
  for (let j = 0; j < ringCount; j++) {
    const s = (j / (ringCount - 1)) * 2 - 1; // -1 port gunwale -> 0 keel -> +1 starboard gunwale
    const a = Math.abs(s);
    const side = s < 0 ? -1 : 1;
    const xFactor = Math.pow(a, 0.56) * (1 - 0.08 * Math.pow(Math.max(0, a - 0.75) / 0.25, 2));
    const yFactor = Math.pow(a, 1.85);
    pts.push([side * wMax * xFactor, yBot + (yTop - yBot) * yFactor]);
  }
  pts.push([wMax * 0.86, yTop - 0.14]);
  pts.push([-wMax * 0.86, yTop - 0.14]);
  return pts;
}

function buildHullGeometry(): Geometry {
  const sections = [];
  for (let i = 0; i <= STATIONS; i++) {
    const t = i / STATIONS;
    sections.push({ z: zAtT(t), points: hullSection(t) });
  }
  return loft({ sections, cap: true, smooth: true });
}

function buildDeckGeometry(): Geometry {
  const quads: Vec3[][] = [];
  for (let i = 0; i < STATIONS; i++) {
    const t0 = i / STATIONS;
    const t1 = (i + 1) / STATIONS;
    const z0 = zAtT(t0);
    const z1 = zAtT(t1);
    const w0 = Math.max(0.04, widthAt(t0)) * DECK_INSET;
    const w1 = Math.max(0.04, widthAt(t1)) * DECK_INSET;
    const y0 = sheerAt(t0) - DECK_DROP;
    const y1 = sheerAt(t1) - DECK_DROP;
    quads.push([
      [-w0, y0, z0],
      [w0, y0, z0],
      [w1, y1, z1],
      [-w1, y1, z1],
    ]);
  }
  return flatFaces(quads, [0, -100, 0]);
}

// ---------------------------------------------------------------------------
// Small recipe helpers
// ---------------------------------------------------------------------------

/** Sample a quadratic Bezier from a to b that sags by `sag` at its midpoint. */
function ropePoints(a: Vec3, b: Vec3, sag: number, segments = 8): Vec3[] {
  const control: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2];
  const pts: Vec3[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const w0 = (1 - u) * (1 - u);
    const w1 = 2 * u * (1 - u);
    const w2 = u * u;
    pts.push([
      w0 * a[0] + w1 * control[0] + w2 * b[0],
      w0 * a[1] + w1 * control[1] + w2 * b[1],
      w0 * a[2] + w1 * control[2] + w2 * b[2],
    ]);
  }
  return pts;
}

function rope(name: string, a: Vec3, b: Vec3, sag: number, radius: number) {
  return part(name, tube({ points: ropePoints(a, b, sag), radius, radialSegments: 6 }), "ropeHemp");
}

// ---------------------------------------------------------------------------
// Hull + cap rails
// ---------------------------------------------------------------------------

const hullGroup = group("hull", [
  part("hull_body", buildHullGeometry(), "hullOak"),
  part("deck_planking", buildDeckGeometry(), "deckTeak"),
  part("keel", box({ size: [0.32, 0.96, 11.4], bevel: 0.04 }), "tarredKeel", { pos: [0, -0.82, -0.55] }),
  part("rudder", box({ size: [0.24, 1.92, 1.18], bevel: 0.04 }), "darkOak", { pos: [0, -0.34, -6.28] }),
  ...([-1, 1] as const).map((side) => {
    const label = side > 0 ? "starboard" : "port";
    const points: Vec3[] = [];
    for (let i = 0; i <= 18; i++) {
      const z = -5.9 + (i / 18) * 11.2; // stern quarter to just short of the stem
      points.push([side * halfBeamAtZ(z) * 0.92, sheerAtZ(z) + 0.045, z]);
    }
    return part(
      `cap_rail_${label}`,
      tube({ points, radius: 0.085, radialSegments: 8 }),
      "crimsonTrim",
    );
  }),
]);

// ---------------------------------------------------------------------------
// Stern cabin, windows and lantern
// ---------------------------------------------------------------------------

const STERN_FACE_Z = -4.25 - 3.3 / 2; // -5.9

const windowParts: SceneChild[] = [];
const windowX = [-0.78, 0, 0.78];
for (let i = 0; i < windowX.length; i++) {
  const wx = windowX[i];
  windowParts.push(
    part(
      `window_frame_${i + 1}`,
      box({ size: [0.58, 0.62, 0.06], bevel: 0.015 }),
      "goldGilding",
      { pos: [wx, 1.9, STERN_FACE_Z - 0.015] },
    ),
    part(
      `window_glass_${i + 1}`,
      box({ size: [0.44, 0.48, 0.04] }),
      "glassWarm",
      { pos: [wx, 1.9, STERN_FACE_Z - 0.035] },
    ),
    part(
      `window_mullions_${i + 1}`,
      mergeGeometries([
        box({ size: [0.035, 0.46, 0.025] }),
        box({ size: [0.42, 0.035, 0.025] }),
      ]),
      "goldGilding",
      { pos: [wx, 1.9, STERN_FACE_Z - 0.065] },
    ),
  );
}

const sternCabinGroup = group("stern_cabin", [
  part("quarterdeck", box({ size: [3.15, 0.95, 3.3], bevel: 0.05 }), "darkOak", { pos: [0, 1.88, -4.25] }),
  part("quarterdeck_cap", box({ size: [3.25, 0.14, 3.45], bevel: 0.03 }), "deckTeak", { pos: [0, 2.38, -4.25] }),
  ...windowParts,
  part("transom_gilt_trim", box({ size: [3.26, 0.1, 0.1], bevel: 0.025 }), "goldGilding", {
    pos: [0, 2.47, STERN_FACE_Z - 0.02],
  }),
  group(
    "stern_lantern",
    [
      part("lantern_base", cylinder({ radiusTop: 0.18, radiusBottom: 0.08, height: 0.2, segments: 6 }), "antiqueBrass"),
      part(
        "lantern_glass",
        cylinder({ radiusTop: 0.17, radiusBottom: 0.15, height: 0.34, segments: 6 }),
        "lanternGlass",
        { pos: [0, 0.27, 0] },
      ),
      part(
        "lantern_cap",
        cone({ radius: 0.22, height: 0.22, segments: 6 }),
        "antiqueBrass",
        { pos: [0, 0.55, 0] },
      ),
      part(
        "lantern_finial",
        sphere({ radius: 0.055, widthSegments: 10, heightSegments: 6 }),
        "antiqueBrass",
        { pos: [0, 0.71, 0] },
      ),
    ],
    { pos: [0, 2.55, -6.05], scale: 1.05 },
  ),
]);

// ---------------------------------------------------------------------------
// Deck fittings: helm wheel, cargo hatch, rope coils
// ---------------------------------------------------------------------------

const WHEEL_RADIUS = 0.52;
const wheelParts: SceneChild[] = [
  part("wheel_rim", torus({ radius: WHEEL_RADIUS, tube: 0.045, radialSegments: 8, tubularSegments: 20 }), "darkOak", {
    rot: [Math.PI / 2, 0, 0],
  }),
  part("wheel_hub", cylinder({ radius: 0.11, height: 0.16, segments: 10 }), "antiqueBrass", {
    rot: [Math.PI / 2, 0, 0],
  }),
];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * TAU;
  wheelParts.push(
    part(
      `wheel_spoke_${i + 1}`,
      cylinder({ radiusTop: 0.022, radiusBottom: 0.03, height: WHEEL_RADIUS * 2.55, segments: 6 }),
      "hullOak",
      { rot: [0, 0, a] },
    ),
  );
}
wheelParts.push(
  part("wheel_pedestal", box({ size: [0.28, 0.85, 0.34], bevel: 0.03 }), "darkOak", { pos: [0, -0.52, -0.2] }),
);

const hatchZ = 1.45;
const hatchDeckY = deckYAt(hatchZ);
const hatchGrate = mergeGeometries(
  [-0.66, -0.33, 0, 0.33, 0.66].map((z) =>
    transformGeometry(box({ size: [1.24, 0.045, 0.2] }), { pos: [0, 0, z] }),
  ),
);

const coilZ = 2.25;
const coilDeckY = deckYAt(coilZ);

const deckFittingsGroup = group("deck_fittings", [
  group("helm_wheel", wheelParts, { pos: [0, 3.18, -3.55] }),
  group("cargo_hatch", [
    part("hatch_frame", box({ size: [1.55, 0.26, 1.85], bevel: 0.03 }), "darkOak", { pos: [0, 0.05, 0] }),
    part("hatch_grate", hatchGrate, "deckTeak", { pos: [0, 0.2, 0] }),
  ], { pos: [0, hatchDeckY, hatchZ] }),
  part(
    "rope_coil_lower",
    torus({ radius: 0.32, tube: 0.085, radialSegments: 7, tubularSegments: 18 }),
    "ropeHemp",
    { pos: [0.95, coilDeckY + 0.085, coilZ] },
  ),
  part(
    "rope_coil_upper",
    torus({ radius: 0.26, tube: 0.075, radialSegments: 7, tubularSegments: 16 }),
    "ropeHemp",
    { pos: [0.93, coilDeckY + 0.21, coilZ] },
  ),
]);

// ---------------------------------------------------------------------------
// Rigging: mast, crow's nest, spars, shrouds and stays
// ---------------------------------------------------------------------------

const MAST_Z = 0.45;

const riggingGroup = group("rigging", [
  part("mast", cylinder({ radiusTop: 0.15, radiusBottom: 0.26, height: 11.4, segments: 16 }), "darkOak", {
    pos: [0, 6.7, MAST_Z],
  }),
  part("bowsprit", cylinder({ radiusTop: 0.11, radiusBottom: 0.19, height: 4.9, segments: 12 }), "darkOak", {
    pos: [0, 2.45, 7.6],
    rot: [Math.PI * 0.42, 0, 0],
  }),
  part(
    "mast_band_lower",
    torus({ radius: 0.234, tube: 0.028, radialSegments: 6, tubularSegments: 14 }),
    "wroughtIron",
    { pos: [0, 3.8, MAST_Z] },
  ),
  part(
    "mast_band_upper",
    torus({ radius: 0.209, tube: 0.028, radialSegments: 6, tubularSegments: 14 }),
    "wroughtIron",
    { pos: [0, 6.3, MAST_Z] },
  ),
  group(
    "crows_nest",
    [
      part(
        "nest_basket",
        cylinder({ radiusTop: 0.68 * 1.12, radiusBottom: 0.68 * 0.88, height: 0.72, segments: 14, cap: false }),
        "nestOak",
        { pos: [0, 0.36, 0] },
      ),
      part("nest_rim", torus({ radius: 0.68 * 1.12, tube: 0.06, radialSegments: 6, tubularSegments: 14 }), "tarredKeel", {
        pos: [0, 0.72, 0],
      }),
      part(
        "nest_floor",
        cylinder({ radius: 0.68 * 0.88, height: 0.12, segments: 14 }),
        "deckTeak",
      ),
    ],
    { pos: [0, 8.9, MAST_Z] },
  ),
  part("yard", cylinder({ radiusTop: 0.08, radiusBottom: 0.1, height: 6.4, segments: 8 }), "hullOak", {
    pos: [0, 7.6, 0.78],
    rot: [0, 0, Math.PI / 2],
  }),
  part("boom", cylinder({ radiusTop: 0.09, radiusBottom: 0.11, height: 5.2, segments: 8 }), "hullOak", {
    pos: [0, 3.05, -2.15],
    rot: [Math.PI / 2, 0, 0],
  }),
  // Shrouds: two per side, from the cap rail up to the mast.
  ...([-1, 1] as const).flatMap((side) => {
    const label = side > 0 ? "starboard" : "port";
    const aftX = side * halfBeamAtZ(0.15) * 0.92;
    const foreX = side * halfBeamAtZ(0.85) * 0.92;
    const topX = side * 0.17;
    return [
      rope(`shroud_${label}_aft`, [aftX, sheerAtZ(0.15) + 0.05, 0.15], [topX, 9.2, MAST_Z], 0.08, 0.032),
      rope(`shroud_${label}_fore`, [foreX, sheerAtZ(0.85) + 0.05, 0.85], [topX, 9.2, MAST_Z], 0.08, 0.032),
    ];
  }),
  rope("forestay", [0, 10.6, MAST_Z], [0, 3.05, 9.8], 0.22, 0.035),
  rope("backstay", [0, 10.6, MAST_Z], [0, 2.45, -5.8], 0.25, 0.032),
  rope("bobstay", [0, 2.98, 9.83], [0, 1.05, 6.26], 0.06, 0.026),
]);

// ---------------------------------------------------------------------------
// Armament: two swivel-mounted deck cannons
// ---------------------------------------------------------------------------

// Turned bronze barrel: cascabel knob, breech rings, chase, muzzle swell and bore.
const BARREL_PROFILE: Array<[number, number]> = [
  [0, -0.45],
  [0.09, -0.42],
  [0.16, -0.28],
  [0.17, 0.05],
  [0.135, 0.65],
  [0.155, 0.82],
  [0.125, 0.95],
  [0.075, 0.95],
  [0.06, 0.5],
  [0, 0.46],
];

function cannon(side: -1 | 1) {
  const label = side > 0 ? "starboard" : "port";
  const yaw = side * Math.PI * 0.5;
  const z = 0.4;
  const p = (name: string) => `cannon_${label}_${name}`;
  const trucks: SceneChild[] = [];
  const truckPositions: Array<[string, number, number]> = [
    ["fore_out", 0.31, 0.28],
    ["fore_in", -0.31, 0.28],
    ["aft_out", 0.31, -0.28],
    ["aft_in", -0.31, -0.28],
  ];
  for (const [tag, tx, tz] of truckPositions) {
    trucks.push(
      part(
        p(`truck_${tag}`),
        cylinder({ radius: 0.14, height: 0.1, segments: 10 }),
        "tarredKeel",
        { pos: [tx, 0.14, tz], rot: [0, 0, Math.PI / 2] },
      ),
    );
  }
  return group(
    `cannon_${label}`,
    [
      part(p("carriage"), box({ size: [0.55, 0.36, 0.92], bevel: 0.03 }), "darkOak", { pos: [0, 0.28, 0] }),
      ...trucks,
      part(p("barrel"), lathe({ profile: BARREL_PROFILE, segments: 14 }), "antiqueBrass", {
        pos: [0, 0.54, 0.26],
        rot: [Math.PI / 2, 0, 0],
      }),
    ],
    { pos: [side * 1.28, deckYAt(z) + 0.01, z], rot: [0, yaw, 0], scale: 0.68 },
  );
}

const armamentGroup = group("armament", [cannon(1), cannon(-1)]);

// ---------------------------------------------------------------------------
// Anchor stowed on the starboard bow
// ---------------------------------------------------------------------------

const ANCHOR_Z = 3.75;
const ANCHOR_Y = 1.5; // shoulder height of the shank
const ANCHOR_R = 0.34; // fluke arc radius
const ANCHOR_ARM_Y = ANCHOR_Y - 0.36; // centre height of the fluke arc
const ANCHOR_CROWN_Y = ANCHOR_ARM_Y - ANCHOR_R;
const ANCHOR_X = hullHalfWidthAt(ANCHOR_Z, 1.2) + 0.22;
const SHANK_TOP = ANCHOR_Y + 0.62;
const SHANK_BOTTOM = ANCHOR_CROWN_Y - 0.02;
// Hang the anchor flat against the hull: arc lies in the YZ plane (arms fore-aft).
const FLUKE_QUAT = quatMultiply(quatFromEulerXYZ([0, Math.PI / 2, 0]), quatFromEulerXYZ([Math.PI / 2, 0, 0]));

const anchorLashZ = 4.1;
const anchorGroup = group("anchor_gear", [
  part(
    "anchor_shank",
    cylinder({
      radiusTop: 0.055,
      radiusBottom: 0.05,
      height: SHANK_TOP - SHANK_BOTTOM,
      segments: 8,
    }),
    "wroughtIron",
    { pos: [ANCHOR_X, (SHANK_TOP + SHANK_BOTTOM) / 2, ANCHOR_Z] },
  ),
  part("anchor_stock", cylinder({ radius: 0.035, height: 0.78, segments: 6 }), "wroughtIron", {
    pos: [ANCHOR_X, ANCHOR_Y + 0.38, ANCHOR_Z],
    rot: [0, 0, Math.PI / 2],
  }),
  part("anchor_ring", torus({ radius: 0.085, tube: 0.025, radialSegments: 6, tubularSegments: 10 }), "wroughtIron", {
    pos: [ANCHOR_X, SHANK_TOP + 0.05, ANCHOR_Z],
    rot: [0, 0, Math.PI / 2],
  }),
  part(
    "anchor_fluke",
    torus({ radius: ANCHOR_R, tube: 0.055, radialSegments: 6, tubularSegments: 14, arc: Math.PI }),
    "wroughtIron",
    { pos: [ANCHOR_X, ANCHOR_ARM_Y, ANCHOR_Z], quat: FLUKE_QUAT },
  ),
  part("anchor_palm_a", cone({ radius: 0.075, height: 0.24, segments: 6 }), "wroughtIron", {
    pos: [ANCHOR_X, ANCHOR_ARM_Y + 0.11, ANCHOR_Z + ANCHOR_R],
  }),
  part("anchor_palm_b", cone({ radius: 0.075, height: 0.24, segments: 6 }), "wroughtIron", {
    pos: [ANCHOR_X, ANCHOR_ARM_Y + 0.11, ANCHOR_Z - ANCHOR_R],
  }),
  rope(
    "anchor_lashing",
    [ANCHOR_X, SHANK_TOP + 0.12, ANCHOR_Z],
    [halfBeamAtZ(anchorLashZ) * 0.92, sheerAtZ(anchorLashZ) + 0.08, anchorLashZ],
    0.02,
    0.022,
  ),
]);

// ---------------------------------------------------------------------------
// Asset definition
// ---------------------------------------------------------------------------

export default defineAsset({
  name: "sloop_hull",
  title: "Sloop Hull",
  description:
    "Caribbean sloop hull rebuilt from Isla Calavera's procedural ship recipe: lofted oak hull, teak deck, stern cabin with warm windows and lantern, helm wheel, cargo hatch, mast with crow's nest, deck cannons, rigging and bow anchor.",
  units: "meters",
  background: "#0d1a26",
  palette: {
    darkOak: { color: "#4b2f1c", roughness: 0.84, metallic: 0.04, texture: "wood" },
    hullOak: { color: "#734a2b", roughness: 0.78, metallic: 0.04, texture: "wood" },
    deckTeak: { color: "#a4825c", roughness: 0.74, metallic: 0.02, texture: "wood" },
    tarredKeel: { color: "#261d17", roughness: 0.9, metallic: 0.06, texture: "wood" },
    crimsonTrim: { color: "#8c2320", roughness: 0.64, metallic: 0.08 },
    goldGilding: { color: "#d9a841", roughness: 0.24, metallic: 0.94, texture: "metal" },
    antiqueBrass: { color: "#b88f46", roughness: 0.28, metallic: 0.92, texture: "metal" },
    wroughtIron: { color: "#2b3036", roughness: 0.46, metallic: 0.88, texture: "metal" },
    ropeHemp: { color: "#9b8259", roughness: 0.94, metallic: 0, texture: "fabric" },
    nestOak: { color: "#4b2f1c", roughness: 0.84, metallic: 0.04, doubleSided: true, texture: "wood" },
    glassWarm: {
      color: "#ffd58a",
      roughness: 0.12,
      metallic: 0.05,
      emissive: "#d9872b",
      emissiveStrength: 0.55,
      alpha: 0.86,
    },
    lanternGlass: {
      color: "#ffe4aa",
      roughness: 0.14,
      metallic: 0,
      emissive: "#ffa33b",
      emissiveStrength: 1.05,
      alpha: 0.78,
    },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 120 },
  build: () => [hullGroup, sternCabinGroup, deckFittingsGroup, riggingGroup, armamentGroup, anchorGroup],
});
