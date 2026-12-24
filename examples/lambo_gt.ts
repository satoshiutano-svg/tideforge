// Lamborghini-style wedge supercar (Tideforge recipe).
// Y-up, meters, front at +Z: ~4.8 m long, 2.0 m wide, 1.1 m tall.
// Angular flat-shaded wedge body (loft), dark glass canopy (loft), carbon aero,
// big fixed rear wing, multi-spoke forged wheels with brake discs, emissive lights.

import {
  defineAsset,
  group,
  part,
  box,
  cylinder,
  torus,
  lathe,
  loft,
  tube,
  extrude,
  mergeGeometries,
  transformGeometry,
  type Geometry,
  type SceneChild,
  type Vec3,
} from "tideforge";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

type P2 = [number, number];

/** Close a right-half cross-section ([0,y] ... [0,y]) into a full symmetric outline. */
function mirrorSection(half: P2[]): P2[] {
  const out: P2[] = half.slice();
  for (let i = half.length - 2; i >= 1; i--) out.push([-half[i][0], half[i][1]]);
  return out;
}

/** Horizontal plate from an [x, z] plan outline; centred on y = 0, thickness along Y. */
function plateXZ(points: P2[], thickness: number): Geometry {
  const pts: P2[] = points.map(([x, z]) => [x, -z]);
  return transformGeometry(extrude({ points: pts, depth: thickness }), { rot: [-Math.PI / 2, 0, 0] });
}

/** Vertical plate from a [z, y] side outline; centred on x = 0, thickness along X. */
function plateYZ(points: P2[], thickness: number): Geometry {
  const pts: P2[] = points.map(([z, y]) => [z, y]);
  return transformGeometry(extrude({ points: pts, depth: thickness }), { rot: [0, -Math.PI / 2, 0] });
}

// ---------------------------------------------------------------------------
// Main wedge body (loft of angular closed sections)
// ---------------------------------------------------------------------------

interface BodyStation {
  z: number;
  wb: number; // half-width at rocker
  wm: number; // half-width at shoulder (fender peak)
  ym: number; // shoulder height
  wt: number; // half-width of hood/deck outer crease
  yt: number; // hood/deck crease height
  yc: number; // centre spine height
  yb: number; // floor height
}

const BODY_STATIONS: BodyStation[] = [
  // nose tip -> front fender -> cowl -> door -> haunch -> tail
  { z: 2.4, wb: 0.36, wm: 0.56, ym: 0.4, wt: 0.32, yt: 0.43, yc: 0.445, yb: 0.24 },
  { z: 2.26, wb: 0.66, wm: 0.8, ym: 0.47, wt: 0.52, yt: 0.52, yc: 0.54, yb: 0.16 },
  { z: 2.02, wb: 0.8, wm: 0.89, ym: 0.545, wt: 0.6, yt: 0.6, yc: 0.622, yb: 0.125 },
  { z: 1.7, wb: 0.85, wm: 0.93, ym: 0.64, wt: 0.63, yt: 0.665, yc: 0.69, yb: 0.12 },
  { z: 1.42, wb: 0.87, wm: 0.95, ym: 0.775, wt: 0.64, yt: 0.7, yc: 0.725, yb: 0.12 },
  { z: 1.12, wb: 0.87, wm: 0.94, ym: 0.78, wt: 0.62, yt: 0.735, yc: 0.76, yb: 0.12 },
  { z: 0.62, wb: 0.85, wm: 0.91, ym: 0.745, wt: 0.62, yt: 0.775, yc: 0.8, yb: 0.12 },
  { z: 0.05, wb: 0.85, wm: 0.915, ym: 0.76, wt: 0.63, yt: 0.805, yc: 0.83, yb: 0.12 },
  { z: -0.55, wb: 0.875, wm: 0.945, ym: 0.8, wt: 0.65, yt: 0.845, yc: 0.87, yb: 0.12 },
  { z: -1.05, wb: 0.9, wm: 0.965, ym: 0.845, wt: 0.66, yt: 0.875, yc: 0.9, yb: 0.125 },
  { z: -1.42, wb: 0.9, wm: 0.965, ym: 0.86, wt: 0.66, yt: 0.885, yc: 0.91, yb: 0.13 },
  { z: -1.92, wb: 0.88, wm: 0.945, ym: 0.845, wt: 0.63, yt: 0.865, yc: 0.89, yb: 0.16 },
  { z: -2.3, wb: 0.84, wm: 0.905, ym: 0.81, wt: 0.6, yt: 0.83, yc: 0.855, yb: 0.22 },
  { z: -2.4, wb: 0.81, wm: 0.87, ym: 0.79, wt: 0.57, yt: 0.805, yc: 0.83, yb: 0.28 },
];

function bodySection(s: BodyStation): P2[] {
  const yLow = s.yb + 0.055;
  const yMid = yLow + (s.ym - yLow) * 0.72;
  const half: P2[] = [
    [0, s.yb],
    [s.wb * 0.62, s.yb],
    [s.wb, yLow],
    [s.wm * 0.985, yMid],
    [s.wm, s.ym],
    [s.wm * 0.87, s.ym + 0.03],
    [s.wt, s.yt],
    [0, s.yc],
  ];
  return mirrorSection(half);
}

const bodyShell = loft({
  sections: BODY_STATIONS.map((s) => ({ z: s.z, points: bodySection(s) })),
  cap: true,
  smooth: false,
});

// ---------------------------------------------------------------------------
// Glass canopy + painted roof spine
// ---------------------------------------------------------------------------

interface CanopyStation {
  z: number;
  wb: number;
  yb: number;
  wm: number;
  ym: number;
  wr: number;
  yr: number;
  we: number;
  ye: number;
  yt: number;
}

const CANOPY_STATIONS: CanopyStation[] = [
  { z: 1.12, wb: 0.6, yb: 0.745, wm: 0.585, ym: 0.762, wr: 0.555, yr: 0.782, we: 0.34, ye: 0.8, yt: 0.806 },
  { z: 0.8, wb: 0.655, yb: 0.76, wm: 0.6, ym: 0.855, wr: 0.535, yr: 0.95, we: 0.33, ye: 0.998, yt: 1.018 },
  { z: 0.4, wb: 0.665, yb: 0.778, wm: 0.6, ym: 0.925, wr: 0.52, yr: 1.04, we: 0.33, ye: 1.085, yt: 1.1 },
  { z: -0.08, wb: 0.665, yb: 0.8, wm: 0.6, ym: 0.945, wr: 0.518, yr: 1.052, we: 0.33, ye: 1.092, yt: 1.108 },
  { z: -0.52, wb: 0.668, yb: 0.83, wm: 0.6, ym: 0.955, wr: 0.512, yr: 1.042, we: 0.33, ye: 1.083, yt: 1.098 },
  { z: -0.9, wb: 0.672, yb: 0.858, wm: 0.6, ym: 0.942, wr: 0.52, yr: 0.985, we: 0.34, ye: 1.008, yt: 1.02 },
  { z: -1.2, wb: 0.66, yb: 0.87, wm: 0.6, ym: 0.895, wr: 0.545, yr: 0.905, we: 0.36, ye: 0.912, yt: 0.916 },
];

function canopySection(c: CanopyStation): P2[] {
  const half: P2[] = [
    [0, c.yb],
    [c.wb, c.yb],
    [c.wm, c.ym],
    [c.wr, c.yr],
    [c.we, c.ye],
    [0, c.yt],
  ];
  return mirrorSection(half);
}

const canopyGlass = loft({
  sections: CANOPY_STATIONS.map((c) => ({ z: c.z, points: canopySection(c) })),
  cap: true,
  smooth: true,
});

interface RoofStation {
  z: number;
  wr: number;
  yr: number;
  yt: number;
}

const ROOF_STATIONS: RoofStation[] = [
  { z: 0.34, wr: 0.519, yr: 1.042, yt: 1.101 },
  { z: 0.1, wr: 0.519, yr: 1.048, yt: 1.106 },
  { z: -0.12, wr: 0.5175, yr: 1.0525, yt: 1.108 },
  { z: -0.36, wr: 0.514, yr: 1.046, yt: 1.102 },
  { z: -0.62, wr: 0.514, yr: 1.027, yt: 1.077 },
];

const roofPanel = loft({
  sections: ROOF_STATIONS.map((r) => {
    const half: P2[] = [
      [0, r.yt - 0.06],
      [r.wr - 0.03, r.yr - 0.035],
      [r.wr + 0.014, r.yr - 0.006],
      [r.wr + 0.012, r.yr + 0.006],
      [r.wr * 0.6, (r.yr + r.yt) / 2 + 0.01],
      [0, r.yt + 0.014],
    ];
    return { z: r.z, points: mirrorSection(half) };
  }),
  cap: true,
  smooth: true,
});

// A-pillar + window sill frame tubes
const framePieces: Geometry[] = [];
const A_PILLAR_POINTS: Array<[number, number, number, number]> = [
  // [z, wb, yb, wr/yr mix] -> use explicit [x, y, z]
  [0.57, 0.794, 1.11],
  [0.55, 0.9, 0.95],
  [0.535, 0.962, 0.8],
  [0.523, 1.005, 0.6],
  [0.519, 1.05, 0.36],
];
const BELT_POINTS: Array<[number, number, number]> = [
  [0.638, 0.762, 1.0],
  [0.66, 0.772, 0.8],
  [0.67, 0.79, 0.4],
  [0.67, 0.812, -0.08],
  [0.672, 0.842, -0.52],
  [0.676, 0.868, -0.9],
  [0.668, 0.878, -1.08],
];
for (const side of [-1, 1] as const) {
  framePieces.push(
    tube({
      points: A_PILLAR_POINTS.map(([x, y, z]) => [side * x, y, z] as Vec3),
      radius: 0.024,
      radialSegments: 6,
    }),
    tube({
      points: BELT_POINTS.map(([x, y, z]) => [side * x, y, z] as Vec3),
      radius: 0.016,
      radialSegments: 6,
    }),
  );
}
const canopyFrame = mergeGeometries(framePieces);

// ---------------------------------------------------------------------------
// Wheels: lathe tyre + dished rim + twin 5-spoke design + brake disc/caliper
// ---------------------------------------------------------------------------

interface WheelSpec {
  x: number;
  z: number;
  radius: number;
  width: number;
  archX: number;
  wellX: number;
}

const WHEEL_FRONT: WheelSpec = {
  x: 0.865,
  z: 1.42,
  radius: 0.35,
  width: 0.25,
  archX: 0.952,
  wellX: 0.925,
};
const WHEEL_REAR: WheelSpec = {
  x: 0.84,
  z: -1.42,
  radius: 0.365,
  width: 0.31,
  archX: 0.966,
  wellX: 0.93,
};

function buildSpokes(halfWidth: number, rimR: number): Geometry {
  const L = rimR * 0.95;
  const pieces: Geometry[] = [];
  for (let k = 0; k < 5; k++) {
    const base = (k / 5) * Math.PI * 2 + 0.31;
    for (const off of [-0.115, 0.115]) {
      const a = base + off;
      const g = extrude({ points: [[-0.012, 0.03], [0.012, 0.03], [0.02, L], [-0.02, L]], depth: 0.05 });
      pieces.push(transformGeometry(g, { rot: [a, Math.PI / 2, 0] }));
    }
  }
  return transformGeometry(mergeGeometries(pieces), { pos: [halfWidth * 0.64, 0, 0] });
}

function buildWheel(prefix: string, side: 1 | -1, spec: WheelSpec, caliperAngle: number): SceneChild {
  const R = spec.radius;
  const hw = spec.width / 2;
  const rimR = R * 0.69;

  const tyreProfile: P2[] = [
    [R * 0.66, -hw * 0.95],
    [R * 0.8, -hw],
    [R * 0.94, -hw * 0.86],
    [R * 0.99, -hw * 0.62],
    [R, -hw * 0.25],
    [R, hw * 0.25],
    [R * 0.99, hw * 0.62],
    [R * 0.94, hw * 0.86],
    [R * 0.8, hw],
    [R * 0.66, hw * 0.95],
  ];
  const tyre = transformGeometry(lathe({ profile: tyreProfile, segments: 24, cap: false }), {
    rot: [0, 0, Math.PI / 2],
  });

  const rimProfile: P2[] = [
    [rimR * 0.93, -hw * 0.72],
    [rimR, -hw * 0.6],
    [rimR, hw * 0.56],
    [rimR * 1.05, hw * 0.68],
    [rimR * 0.97, hw * 0.82],
    [rimR * 0.9, hw * 0.78],
    [rimR * 0.9, hw * 0.52],
  ];
  const rim = transformGeometry(lathe({ profile: rimProfile, segments: 24, cap: false }), {
    rot: [0, 0, -Math.PI / 2],
  });

  const lip = torus({ radius: rimR * 1.045, tube: 0.011, radialSegments: 5, tubularSegments: 20 });
  const backing = cylinder({ radius: rimR * 0.92, height: 0.02, segments: 16 });
  const disc = cylinder({ radius: R * 0.6, height: 0.028, segments: 20 });
  const hub = cylinder({ radius: 0.06, height: 0.055, segments: 12 });
  const spokeGeo = buildSpokes(hw, rimR);
  const calR = R * 0.47;
  const caliper = box({ size: [0.062, R * 0.42, R * 0.2], bevel: 0.012 });

  return group(
    prefix,
    [
      part(`${prefix}_tyre`, tyre, "rubber"),
      part(`${prefix}_rim`, rim, "rimMetal"),
      part(`${prefix}_lip`, lip, "spokeMetal", { pos: [hw * 0.74, 0, 0], rot: [0, 0, Math.PI / 2] }),
      part(`${prefix}_backing`, backing, "matteBlack", { pos: [-hw * 0.5, 0, 0], rot: [0, 0, -Math.PI / 2] }),
      part(`${prefix}_spokes`, spokeGeo, "spokeMetal"),
      part(`${prefix}_hub`, hub, "rimMetal", { pos: [hw * 0.66, 0, 0], rot: [0, 0, -Math.PI / 2] }),
      part(`${prefix}_disc`, disc, "brakeSteel", { pos: [hw * 0.1, 0, 0], rot: [0, 0, -Math.PI / 2] }),
      part(`${prefix}_caliper`, caliper, "caliper", {
        pos: [hw * 0.1, calR * Math.cos(caliperAngle), calR * Math.sin(caliperAngle)],
        rot: [caliperAngle, 0, 0],
      }),
    ],
    { pos: [side * spec.x, R, spec.z], rot: [0, side > 0 ? 0 : Math.PI, 0] },
  );
}

function buildArch(prefix: string, side: 1 | -1, spec: WheelSpec): SceneChild[] {
  const archR = spec.radius + 0.062;
  const pts: Vec3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = -0.14 + (i / 12) * (Math.PI + 0.28);
    pts.push([
      side * (spec.archX + 0.004),
      spec.radius + archR * Math.sin(a),
      spec.z + archR * Math.cos(a),
    ]);
  }
  const lip = tube({ points: pts, radius: 0.028, radialSegments: 6 });

  // Dark arch backing: half-disc side plate (never dips below the ground).
  const Rw = spec.radius + 0.07;
  const archProfile: P2[] = [[spec.z - Rw, spec.radius - 0.02], [spec.z - Rw, spec.radius]];
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI - (i / 10) * Math.PI;
    archProfile.push([spec.z + Rw * Math.cos(a), spec.radius + Rw * Math.sin(a)]);
  }
  archProfile.push([spec.z + Rw, spec.radius - 0.02]);
  const well = plateYZ(archProfile, 0.02);
  return [
    part(`${prefix}_lip`, lip, "paint"),
    part(`${prefix}_well`, well, "matteBlack", { pos: [side * spec.wellX, 0, 0] }),
  ];
}

// ---------------------------------------------------------------------------
// Aero: splitter, skirts, side intakes, diffuser, rear wing
// ---------------------------------------------------------------------------

const SPLITTER_PLAN: P2[] = [
  [-0.74, 1.5],
  [-0.96, 1.7],
  [-0.99, 2.02],
  [-0.82, 2.34],
  [-0.42, 2.44],
  [0.42, 2.44],
  [0.82, 2.34],
  [0.99, 2.02],
  [0.96, 1.7],
  [0.74, 1.5],
];

const INTAKE_FRAME_PROFILE: P2[] = [
  [-0.48, 0.56],
  [-0.6, 0.83],
  [-1.02, 0.87],
  [-1.07, 0.52],
  [-0.76, 0.43],
];

const INTAKE_MOUTH_PROFILE: P2[] = [
  [-0.53, 0.6],
  [-0.63, 0.8],
  [-0.98, 0.835],
  [-1.02, 0.56],
  [-0.78, 0.49],
];

const diffuserFins: Geometry[] = [];
for (const fx of [-0.54, -0.27, 0, 0.27, 0.54]) {
  diffuserFins.push(
    transformGeometry(box({ size: [0.028, 0.13, 0.56], bevel: 0.006 }), {
      pos: [fx, 0.165, -2.12],
      rot: [0.33, 0, 0],
    }),
  );
}

const WING_PROFILE: P2[] = [
  [0.2, 0.02],
  [0.05, 0.05],
  [-0.16, 0.03],
  [-0.21, 0.005],
  [-0.18, -0.012],
  [0.12, -0.008],
];

const ENDPLATE_PROFILE: P2[] = [
  [0.25, 0.1],
  [0.27, 0.04],
  [0.21, -0.09],
  [-0.24, -0.12],
  [-0.28, 0],
  [-0.14, 0.105],
];

// ---------------------------------------------------------------------------
// Engine cover louvers + rear grille bars (merged)
// ---------------------------------------------------------------------------

const louverPieces: Geometry[] = [];
for (let i = 0; i < 6; i++) {
  const z = -1.32 - i * 0.095;
  const y = 0.932 + (z + 1.56) * 0.04;
  louverPieces.push(
    transformGeometry(box({ size: [0.74, 0.018, 0.052], bevel: 0.005 }), {
      pos: [0, y, z],
      rot: [-0.5, 0, 0],
    }),
  );
}
const engineLouvers = mergeGeometries(louverPieces);

const grilleBars: Geometry[] = [];
for (const gx of [-0.45, -0.15, 0.15, 0.45]) {
  grilleBars.push(transformGeometry(box({ size: [0.024, 0.23, 0.026] }), { pos: [gx, 0.56, -2.43] }));
}
const rearGrilleBars = mergeGeometries(grilleBars);

const exhaustInners = mergeGeometries([
  transformGeometry(cylinder({ radius: 0.048, height: 0.016, segments: 6 }), {
    pos: [-0.13, 0.432, -2.457],
    rot: [Math.PI / 2, 0, 0],
  }),
  transformGeometry(cylinder({ radius: 0.048, height: 0.016, segments: 6 }), {
    pos: [0.13, 0.432, -2.457],
    rot: [Math.PI / 2, 0, 0],
  }),
]);

// ---------------------------------------------------------------------------
// Assemble children
// ---------------------------------------------------------------------------

const wheelsGroup = group("wheels", [
  buildWheel("wheel_fl", -1, WHEEL_FRONT, 1.15),
  buildWheel("wheel_fr", 1, WHEEL_FRONT, -1.15),
  buildWheel("wheel_rl", -1, WHEEL_REAR, 1.15),
  buildWheel("wheel_rr", 1, WHEEL_REAR, -1.15),
]);

const archesGroup = group("arches", [
  ...buildArch("arch_fl", -1, WHEEL_FRONT),
  ...buildArch("arch_fr", 1, WHEEL_FRONT),
  ...buildArch("arch_rl", -1, WHEEL_REAR),
  ...buildArch("arch_rr", 1, WHEEL_REAR),
]);

const bodyGroup = group("body", [
  part("body_shell", bodyShell, "paint"),
  part("roof_panel", roofPanel, "paint"),
  part("engine_cover", box({ size: [0.88, 0.024, 0.62], bevel: 0.008 }), "matteBlack", {
    pos: [0, 0.912, -1.56],
    rot: [-0.04, 0, 0],
  }),
  part("engine_louvers", engineLouvers, "grilleMetal"),
  part("rear_grille", box({ size: [1.44, 0.27, 0.04], bevel: 0.01 }), "matteBlack", {
    pos: [0, 0.56, -2.405],
  }),
  part("rear_grille_bars", rearGrilleBars, "grilleMetal"),
  part("hood_vent_l", box({ size: [0.1, 0.014, 0.34], bevel: 0.004 }), "matteBlack", {
    pos: [-0.34, 0.706, 1.53],
    rot: [0.12, 0, 0.04],
  }),
  part("hood_vent_r", box({ size: [0.1, 0.014, 0.34], bevel: 0.004 }), "matteBlack", {
    pos: [0.34, 0.706, 1.53],
    rot: [0.12, 0, -0.04],
  }),
]);

const canopyGroup = group("canopy", [
  part("canopy_glass", canopyGlass, "glassDark"),
  part("canopy_frame", canopyFrame, "trimBlack"),
]);

const aeroGroup = group("aero", [
  part("splitter", plateXZ(SPLITTER_PLAN, 0.028), "carbon", { pos: [0, 0.112, 0] }),
  part("splitter_fence_l", box({ size: [0.03, 0.075, 0.3], bevel: 0.006 }), "carbon", {
    pos: [-0.965, 0.155, 1.95],
    rot: [0, 0.15, 0],
  }),
  part("splitter_fence_r", box({ size: [0.03, 0.075, 0.3], bevel: 0.006 }), "carbon", {
    pos: [0.965, 0.155, 1.95],
    rot: [0, -0.15, 0],
  }),
  part("side_skirt_l", box({ size: [0.095, 0.04, 1.8], bevel: 0.01 }), "carbon", {
    pos: [-0.935, 0.108, 0.02],
  }),
  part("side_skirt_r", box({ size: [0.095, 0.04, 1.8], bevel: 0.01 }), "carbon", {
    pos: [0.935, 0.108, 0.02],
  }),
  part("skirt_fin_l", plateYZ([[-0.62, 0.095], [-0.86, 0.095], [-0.88, 0.185], [-0.76, 0.165]], 0.03), "carbon", {
    pos: [-0.952, 0, 0],
  }),
  part("skirt_fin_r", plateYZ([[-0.62, 0.095], [-0.86, 0.095], [-0.88, 0.185], [-0.76, 0.165]], 0.03), "carbon", {
    pos: [0.952, 0, 0],
  }),
  part("intake_frame_l", plateYZ(INTAKE_FRAME_PROFILE, 0.1), "paint", { pos: [-0.942, 0, 0] }),
  part("intake_frame_r", plateYZ(INTAKE_FRAME_PROFILE, 0.1), "paint", { pos: [0.942, 0, 0] }),
  part("intake_mouth_l", plateYZ(INTAKE_MOUTH_PROFILE, 0.012), "matteBlack", { pos: [-0.992, 0, 0] }),
  part("intake_mouth_r", plateYZ(INTAKE_MOUTH_PROFILE, 0.012), "matteBlack", { pos: [0.992, 0, 0] }),
  part("intake_blade_l", box({ size: [0.018, 0.035, 0.42], bevel: 0.005 }), "carbon", {
    pos: [-0.998, 0.665, -0.78],
    rot: [0.12, 0, 0],
  }),
  part("intake_blade_r", box({ size: [0.018, 0.035, 0.42], bevel: 0.005 }), "carbon", {
    pos: [0.998, 0.665, -0.78],
    rot: [0.12, 0, 0],
  }),
  part("brake_duct_l", box({ size: [0.024, 0.13, 0.24], bevel: 0.006 }), "matteBlack", {
    pos: [-0.876, 0.4, 2.02],
    rot: [0, 0.24, 0],
  }),
  part("brake_duct_r", box({ size: [0.024, 0.13, 0.24], bevel: 0.006 }), "matteBlack", {
    pos: [0.876, 0.4, 2.02],
    rot: [0, -0.24, 0],
  }),
  part("diffuser", box({ size: [1.56, 0.035, 0.6], bevel: 0.01 }), "carbon", {
    pos: [0, 0.208, -2.12],
    rot: [0.33, 0, 0],
  }),
  part("diffuser_fins", mergeGeometries(diffuserFins), "carbon"),
  part("wing_blade", plateYZ(WING_PROFILE, 1.86), "paint", { pos: [0, 0.98, -2.1] }),
  part("wing_endplate_l", plateYZ(ENDPLATE_PROFILE, 0.028), "carbon", { pos: [-0.935, 0.98, -2.1] }),
  part("wing_endplate_r", plateYZ(ENDPLATE_PROFILE, 0.028), "carbon", { pos: [0.935, 0.98, -2.1] }),
  part("wing_strut_l", box({ size: [0.055, 0.34, 0.13], bevel: 0.008 }), "carbon", {
    pos: [-0.46, 0.865, -2.0],
    rot: [-0.42, 0, 0],
  }),
  part("wing_strut_r", box({ size: [0.055, 0.34, 0.13], bevel: 0.008 }), "carbon", {
    pos: [0.46, 0.865, -2.0],
    rot: [-0.42, 0, 0],
  }),
]);

const lightsGroup = group("lights", [
  part("headlight_l", box({ size: [0.17, 0.045, 0.4], bevel: 0.012 }), "trimBlack", {
    pos: [-0.65, 0.572, 2.09],
    rot: [0.28, 0.34, 0.13],
  }),
  part("headlight_r", box({ size: [0.17, 0.045, 0.4], bevel: 0.012 }), "trimBlack", {
    pos: [0.65, 0.572, 2.09],
    rot: [0.28, -0.34, -0.13],
  }),
  part("drl_l", box({ size: [0.05, 0.02, 0.34], bevel: 0.004 }), "drlWhite", {
    pos: [-0.655, 0.598, 2.085],
    rot: [0.28, 0.34, 0.13],
  }),
  part("drl_r", box({ size: [0.05, 0.02, 0.34], bevel: 0.004 }), "drlWhite", {
    pos: [0.655, 0.598, 2.085],
    rot: [0.28, -0.34, -0.13],
  }),
  part("tail_strip", box({ size: [1.34, 0.052, 0.035], bevel: 0.006 }), "tailRed", {
    pos: [0, 0.762, -2.418],
  }),
  part("tail_corner_l", box({ size: [0.24, 0.05, 0.035], bevel: 0.006 }), "tailRed", {
    pos: [-0.74, 0.735, -2.415],
    rot: [0, 0, 0.62],
  }),
  part("tail_corner_r", box({ size: [0.24, 0.05, 0.035], bevel: 0.006 }), "tailRed", {
    pos: [0.74, 0.735, -2.415],
    rot: [0, 0, -0.62],
  }),
  part("exhaust_trim", box({ size: [0.46, 0.17, 0.05], bevel: 0.012 }), "carbon", {
    pos: [0, 0.432, -2.385],
  }),
  part("exhaust_l", cylinder({ radius: 0.062, height: 0.115, segments: 6 }), "exhaustMetal", {
    pos: [-0.13, 0.432, -2.395],
    rot: [Math.PI / 2, 0, 0],
  }),
  part("exhaust_r", cylinder({ radius: 0.062, height: 0.115, segments: 6 }), "exhaustMetal", {
    pos: [0.13, 0.432, -2.395],
    rot: [Math.PI / 2, 0, 0],
  }),
  part("exhaust_inners", exhaustInners, "matteBlack"),
]);

const detailsGroup = group("details", [
  part("front_grille", box({ size: [0.58, 0.085, 0.06], bevel: 0.012 }), "matteBlack", {
    pos: [0, 0.335, 2.405],
  }),
  part("bumper_intake_l", box({ size: [0.235, 0.072, 0.07], bevel: 0.012 }), "matteBlack", {
    pos: [-0.615, 0.318, 2.3],
    rot: [0, -0.58, 0.1],
  }),
  part("bumper_intake_r", box({ size: [0.235, 0.072, 0.07], bevel: 0.012 }), "matteBlack", {
    pos: [0.615, 0.318, 2.3],
    rot: [0, 0.58, -0.1],
  }),
  part("mirror_stalk_l", box({ size: [0.11, 0.025, 0.05], bevel: 0.006 }), "carbon", {
    pos: [-0.895, 0.845, 0.76],
    rot: [0, 0, -0.25],
  }),
  part("mirror_stalk_r", box({ size: [0.11, 0.025, 0.05], bevel: 0.006 }), "carbon", {
    pos: [0.895, 0.845, 0.76],
    rot: [0, 0, 0.25],
  }),
  part("mirror_housing_l", box({ size: [0.11, 0.065, 0.11], bevel: 0.02 }), "paint", {
    pos: [-0.945, 0.878, 0.755],
    rot: [0, 0.1, 0.12],
  }),
  part("mirror_housing_r", box({ size: [0.11, 0.065, 0.11], bevel: 0.02 }), "paint", {
    pos: [0.945, 0.878, 0.755],
    rot: [0, -0.1, -0.12],
  }),
  part("mirror_glass_l", box({ size: [0.088, 0.048, 0.012] }), "mirrorGlass", {
    pos: [-0.947, 0.878, 0.693],
    rot: [0, 0.1, 0.12],
  }),
  part("mirror_glass_r", box({ size: [0.088, 0.048, 0.012] }), "mirrorGlass", {
    pos: [0.947, 0.878, 0.693],
    rot: [0, -0.1, -0.12],
  }),
]);

export default defineAsset({
  name: "lambo_gt",
  title: "Lambo GT Wedge Supercar",
  description:
    "Lamborghini-style wedge supercar: angular lofted body, dark glass canopy, carbon splitter, side intakes, diffuser, fixed rear wing, twin-five-spoke forged wheels with brake discs, emissive tail strip and DRLs.",
  units: "meters",
  background: "#15171b",
  palette: {
    paint: { color: "#f05a12", roughness: 0.25, metallic: 0.5 },
    carbon: { color: "#15171b", roughness: 0.38, metallic: 0.35 },
    trimBlack: { color: "#0b0c0e", roughness: 0.62, metallic: 0.2 },
    matteBlack: { color: "#060708", roughness: 0.92, metallic: 0 },
    glassDark: { color: "#0d131a", roughness: 0.06, metallic: 0.55 },
    rubber: { color: "#0c0d0e", roughness: 0.9, metallic: 0 },
    rimMetal: { color: "#2c3036", roughness: 0.3, metallic: 0.88, texture: "metal" },
    spokeMetal: { color: "#c6ccd4", roughness: 0.18, metallic: 0.95, texture: "metal" },
    brakeSteel: { color: "#8f959c", roughness: 0.34, metallic: 0.9, texture: "metal" },
    caliper: { color: "#f2c218", roughness: 0.32, metallic: 0.35 },
    exhaustMetal: { color: "#4b4f55", roughness: 0.3, metallic: 0.95, texture: "metal" },
    grilleMetal: { color: "#3a3d42", roughness: 0.42, metallic: 0.85, texture: "metal" },
    mirrorGlass: { color: "#b8c4d0", roughness: 0.08, metallic: 1 },
    tailRed: { color: "#ff1e14", roughness: 0.25, metallic: 0.1, emissive: "#ff1208", emissiveStrength: 2.4 },
    drlWhite: { color: "#eaf4ff", roughness: 0.2, metallic: 0.1, emissive: "#cfe8ff", emissiveStrength: 2.6 },
  },
  budget: { triangles: 12000, bytes: 700000, parts: 120 },
  build: () => [
    bodyGroup,
    canopyGroup,
    wheelsGroup,
    archesGroup,
    aeroGroup,
    lightsGroup,
    detailsGroup,
  ],
});
