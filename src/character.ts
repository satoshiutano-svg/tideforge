// Phase 2 organic character layer: SDF-sculpted humanoid base (head, body,
// hands, feet) and garment generators (body-offset cloth shells with folds,
// lofted elliptical tubes, draped panels, collars). Pure code + deterministic.
// Character stands at the origin, metres, +Y up, facing +Z.

import type { Geometry } from "./geometry.ts";
import { ensureGeometryUv, mergeGeometries, smoothNormals, transformGeometry } from "./geometry.ts";
import { buildGeometry } from "./mesh-ops.ts";
import { mirrorGeometry, solidifyGeometry } from "./mesh-ops.ts";
import { TAU, type Vec3 } from "./core.ts";
import {
  type Sdf,
  sdCapsule,
  sdEllipsoid,
  sdfMesh,
  sdfSmoothIntersect,
  sdfSmoothSubtract,
  sdfSmoothUnion,
  sdSphere,
} from "./sdf.ts";

// ---------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------

export interface HumanoidLandmarkOptions {
  /** Standing height in metres (default 1.80). */
  height?: number;
  /** A-pose arm angle from straight down in radians (default 0.72 ≈ 41°; 0 = arms down, π/2 = T-pose). */
  armAngle?: number;
}

export interface HumanoidLandmarks {
  height: number;
  armAngle: number;
  /** Head centre. */
  head: Vec3;
  headTop: number;
  neckBase: Vec3;
  shoulderL: Vec3;
  shoulderR: Vec3;
  elbowL: Vec3;
  elbowR: Vec3;
  wristL: Vec3;
  wristR: Vec3;
  chest: Vec3;
  waist: Vec3;
  pelvis: Vec3;
  hipL: Vec3;
  hipR: Vec3;
  kneeL: Vec3;
  kneeR: Vec3;
  ankleL: Vec3;
  ankleR: Vec3;
}

function assertHeight(v: number | undefined): number {
  const h = v ?? 1.8;
  if (typeof h !== "number" || !Number.isFinite(h) || h < 0.4 || h > 3.5) {
    throw new Error("humanoid: height must be a finite number between 0.4 and 3.5 metres");
  }
  return h;
}

function assertArmAngle(v: number | undefined): number {
  const a = v ?? 0.72;
  if (typeof a !== "number" || !Number.isFinite(a) || a < 0 || a > Math.PI / 2 + 1e-9) {
    throw new Error("humanoid: armAngle must be between 0 (arms down) and π/2 (T-pose)");
  }
  return a;
}

/** Skeleton joint positions for the canonical Tideforge humanoid proportions. */
export function humanoidLandmarks(opts: HumanoidLandmarkOptions = {}): HumanoidLandmarks {
  const height = assertHeight(opts.height);
  const armAngle = assertArmAngle(opts.armAngle);
  const k = height / 1.8;
  const sc = (p: Vec3): Vec3 => [p[0] * k, p[1] * k, p[2] * k];
  const dx = Math.sin(armAngle), dy = -Math.cos(armAngle);
  const shR: Vec3 = [0.205, 1.462, 0];
  const elR: Vec3 = [shR[0] + dx * 0.30, shR[1] + dy * 0.30, 0.008];
  const wrR: Vec3 = [elR[0] + dx * 0.27, elR[1] + dy * 0.27, 0.032];
  const mir = (p: Vec3): Vec3 => [-p[0], p[1], p[2]];
  return {
    height, armAngle,
    head: sc([0, 1.705, 0.006]),
    headTop: 1.822 * k,
    neckBase: sc([0, 1.5, -0.005]),
    shoulderL: sc(mir(shR)), shoulderR: sc(shR),
    elbowL: sc(mir(elR)), elbowR: sc(elR),
    wristL: sc(mir(wrR)), wristR: sc(wrR),
    chest: sc([0, 1.34, 0.005]),
    waist: sc([0, 1.12, 0.004]),
    pelvis: sc([0, 0.965, 0]),
    hipL: sc(mir([0.092, 0.895, 0])), hipR: sc([0.092, 0.895, 0]),
    kneeL: sc(mir([0.102, 0.505, 0.012])), kneeR: sc([0.102, 0.505, 0.012]),
    ankleL: sc(mir([0.1, 0.105, -0.005])), ankleR: sc([0.1, 0.105, -0.005]),
  };
}

// ---------------------------------------------------------------------------
// SDF humanoid sculpt
// ---------------------------------------------------------------------------

function smoothMany(base: Sdf, list: Array<[Sdf, number]>): Sdf {
  let out = base;
  for (const [fn, k] of list) out = sdfSmoothUnion(out, fn, k);
  return out;
}

function mirroredCap(a: Vec3, b: Vec3, ra: number, rb?: number): [Sdf, Sdf] {
  return [
    sdCapsule(a, b, ra, rb),
    sdCapsule([-a[0], a[1], a[2]], [-b[0], b[1], b[2]], ra, rb),
  ];
}

function buildBodySdf(lm: HumanoidLandmarks): Sdf {
  // Canonical (height 1.8) coordinates in metres; scaled to `height` after meshing.
  const a = lm.armAngle;
  // --- Torso core -----------------------------------------------------------
  let torso: Sdf = sdEllipsoid([0, 0.975, 0], [0.166, 0.125, 0.112]); // pelvis
  const torsoAdds: Array<[Sdf, number]> = [
    [sdEllipsoid([0, 1.06, 0.0], [0.156, 0.105, 0.106]), 0.045], // lower belly
    [sdEllipsoid([0, 1.145, 0.008], [0.144, 0.125, 0.102]), 0.05], // abdomen
    [sdEllipsoid([0, 1.35, 0.004], [0.186, 0.17, 0.126]), 0.06], // ribcage
    [sdEllipsoid([0, 1.375, -0.058], [0.19, 0.145, 0.086]), 0.05], // upper back
    [sdEllipsoid([0.085, 1.382, 0.07], [0.088, 0.066, 0.058]), 0.032], // pec R
    [sdEllipsoid([-0.085, 1.382, 0.07], [0.088, 0.066, 0.058]), 0.032], // pec L
    [sdEllipsoid([0.074, 0.942, -0.062], [0.078, 0.09, 0.074]), 0.04], // glute R
    [sdEllipsoid([-0.074, 0.942, -0.062], [0.078, 0.09, 0.074]), 0.04], // glute L
  ];
  torso = smoothMany(torso, torsoAdds);
  // Trapezius slopes neck -> shoulders.
  torso = sdfSmoothUnion(torso, sdCapsule([0.17, 1.468, -0.01], [0.01, 1.535, -0.014], 0.05, 0.052), 0.04);
  torso = sdfSmoothUnion(torso, sdCapsule([-0.17, 1.468, -0.01], [-0.01, 1.535, -0.014], 0.05, 0.052), 0.04);
  // Neck.
  torso = sdfSmoothUnion(torso, sdCapsule([0, 1.62, 0.0], [0, 1.49, -0.008], 0.05, 0.057), 0.028);

  // --- Arms (mirrored pairs) ------------------------------------------------
  const dx = Math.sin(a), dy = -Math.cos(a);
  const sh: Vec3 = [0.205, 1.462, 0];
  const el: Vec3 = [sh[0] + dx * 0.30, sh[1] + dy * 0.30, 0.008];
  const wr: Vec3 = [el[0] + dx * 0.27, el[1] + dy * 0.27, 0.032];
  const armRot: Vec3 = [0, 0, a];
  const armPts = (t: number, ox = 0, oy = 0, oz = 0): Vec3 => [
    sh[0] + (el[0] - sh[0]) * t + ox,
    sh[1] + (el[1] - sh[1]) * t + oy,
    sh[2] + (el[2] - sh[2]) * t + oz,
  ];
  let body = torso;
  // Deltoids
  body = sdfSmoothUnion(body, sdSphere(sh, 0.068), 0.038);
  body = sdfSmoothUnion(body, sdSphere([-sh[0], sh[1], sh[2]], 0.068), 0.038);
  body = sdfSmoothUnion(body, sdEllipsoid(armPts(0.14), [0.06, 0.085, 0.062], armRot), 0.032);
  body = sdfSmoothUnion(body, sdEllipsoid([-armPts(0.14)[0], armPts(0.14)[1], armPts(0.14)[2]], [0.06, 0.085, 0.062], [-armRot[0], -armRot[1], -armRot[2]]), 0.032);
  // Upper arm + biceps/triceps + elbow + forearm mass
  for (const s of [1, -1]) {
    const sp = (p: Vec3): Vec3 => [p[0] * s, p[1], p[2]];
    const rot: Vec3 = [0, 0, a * s];
    body = sdfSmoothUnion(body, sdCapsule(sp(sh), sp(el), 0.06, 0.046), 0.03);
    body = sdfSmoothUnion(body, sdEllipsoid(sp(armPts(0.48, 0, 0, 0.013)), [0.049, 0.092, 0.051], rot), 0.03);
    body = sdfSmoothUnion(body, sdEllipsoid(sp(armPts(0.52, 0, 0, -0.013)), [0.047, 0.1, 0.05], rot), 0.03);
    body = sdfSmoothUnion(body, sdSphere(sp(el), 0.046), 0.022);
    body = sdfSmoothUnion(body, sdCapsule(sp(el), sp(wr), 0.047, 0.031), 0.025);
    const fmid: Vec3 = [el[0] + (wr[0] - el[0]) * 0.3, el[1] + (wr[1] - el[1]) * 0.3, el[2] + (wr[2] - el[2]) * 0.3];
    body = sdfSmoothUnion(body, sdEllipsoid(sp(fmid), [0.047, 0.088, 0.045], rot), 0.028);
  }

  // --- Legs (mirrored pairs) ------------------------------------------------
  const hip: Vec3 = [0.092, 0.895, 0];
  const knee: Vec3 = [0.102, 0.505, 0.012];
  const ankle: Vec3 = [0.1, 0.105, -0.005];
  for (const s of [1, -1]) {
    const sp = (p: Vec3): Vec3 => [p[0] * s, p[1], p[2]];
    body = sdfSmoothUnion(body, sdSphere(sp(hip), 0.088), 0.04);
    body = sdfSmoothUnion(body, sdCapsule(sp(hip), sp(knee), 0.096, 0.06), 0.035);
    body = sdfSmoothUnion(body, sdEllipsoid([0.098 * s, 0.7, 0.024], [0.078, 0.16, 0.079]), 0.04); // quad
    body = sdfSmoothUnion(body, sdEllipsoid([0.096 * s, 0.7, -0.024], [0.071, 0.15, 0.071]), 0.04); // hamstring
    body = sdfSmoothUnion(body, sdSphere(sp(knee), 0.061), 0.025);
    body = sdfSmoothUnion(body, sdCapsule(sp(knee), sp(ankle), 0.058, 0.034), 0.03);
    body = sdfSmoothUnion(body, sdEllipsoid([0.103 * s, 0.365, -0.027], [0.057, 0.12, 0.063]), 0.035); // calf
  }
  // Cut the open ends cleanly inside the glove/boot sockets.
  body = sdfSmoothIntersect(body, (x, y, z) => 0.02 - y, 0.0);
  return body;
}

function buildHeadSdf(): Sdf {
  // Canonical space (head centre near y = 1.705, z = 0.006).
  let h: Sdf = sdEllipsoid([0, 1.716, -0.004], [0.077, 0.096, 0.097]); // cranium
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.648, 0.024], [0.06, 0.062, 0.074]), 0.035); // jaw
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.606, 0.06], [0.03, 0.026, 0.03]), 0.03); // chin
  h = sdfSmoothUnion(h, sdEllipsoid([0.049, 1.678, 0.05], [0.028, 0.024, 0.032]), 0.024); // cheekbone R
  h = sdfSmoothUnion(h, sdEllipsoid([-0.049, 1.678, 0.05], [0.028, 0.024, 0.032]), 0.024);
  h = sdfSmoothUnion(h, sdCapsule([-0.052, 1.716, 0.077], [0.052, 1.716, 0.077], 0.013, 0.013), 0.02); // brow ridge
  h = sdfSmoothUnion(h, sdSphere([0.079, 1.689, 0.0], 0.0 + 0.021), 0.012); // ear R
  h = sdfSmoothUnion(h, sdSphere([-0.079, 1.689, 0.0], 0.021), 0.012); // ear L
  h = sdfSmoothUnion(h, sdEllipsoid([0.085, 1.694, 0.004], [0.008, 0.026, 0.017]), 0.008); // ear pinna R
  h = sdfSmoothUnion(h, sdEllipsoid([-0.085, 1.694, 0.004], [0.008, 0.026, 0.017]), 0.008);
  h = sdfSmoothUnion(h, sdCapsule([0, 1.708, 0.082], [0, 1.678, 0.096], 0.009, 0.0125), 0.016); // nose bridge/tip
  h = sdfSmoothUnion(h, sdSphere([0.0125, 1.674, 0.094], 0.0095), 0.009); // nostril R
  h = sdfSmoothUnion(h, sdSphere([-0.0125, 1.674, 0.094], 0.0095), 0.009);
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.656, 0.086], [0.024, 0.0065, 0.013]), 0.01); // upper lip
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.643, 0.085], [0.021, 0.0085, 0.013]), 0.009); // lower lip
  // Carve eye sockets, seat eyeballs and cut the mouth crease.
  h = sdfSmoothSubtract(h, sdSphere([0.032, 1.705, 0.086], 0.017), 0.01);
  h = sdfSmoothSubtract(h, sdSphere([-0.032, 1.705, 0.086], 0.017), 0.01);
  h = sdfSmoothUnion(h, sdSphere([0.032, 1.703, 0.0815], 0.0115), 0.004);
  h = sdfSmoothUnion(h, sdSphere([-0.032, 1.703, 0.0815], 0.0115), 0.004);
  h = sdfSmoothSubtract(h, sdSphere([0, 1.6495, 0.104], 0.0065), 0.003);
  return h;
}

/** Right hand SDF in wrist-local space (wrist at origin, fingers toward -Y, fingers curl toward -X). */
function buildHandSdf(): Sdf {
  let h: Sdf = sdCapsule([0, 0.032, 0], [0, -0.012, 0], 0.03, 0.032); // wrist
  h = sdfSmoothUnion(h, sdEllipsoid([0, -0.052, 0.0], [0.0175, 0.052, 0.043]), 0.016); // palm
  h = sdfSmoothUnion(h, sdEllipsoid([-0.008, -0.04, 0.029], [0.019, 0.03, 0.024]), 0.015); // thenar pad
  const fingers: Array<{ z: number; len: number; r: number }> = [
    { z: 0.031, len: 0.074, r: 0.0105 }, // index
    { z: 0.0105, len: 0.082, r: 0.011 }, // middle
    { z: -0.0105, len: 0.076, r: 0.0105 }, // ring
    { z: -0.0305, len: 0.059, r: 0.0092 }, // pinky
  ];
  for (const f of fingers) {
    const base: Vec3 = [-0.002, -0.09, f.z];
    const mid: Vec3 = [-0.008, -0.09 - f.len * 0.54, f.z * 0.98];
    const tip: Vec3 = [-0.022, -0.09 - f.len, f.z * 0.94];
    h = sdfSmoothUnion(h, sdCapsule(base, mid, f.r, f.r * 0.9), 0.006);
    h = sdfSmoothUnion(h, sdCapsule(mid, tip, f.r * 0.9, f.r * 0.78), 0.005);
  }
  // Thumb (forward +Z, curling toward the palm).
  const tb: Vec3 = [-0.006, -0.034, 0.032];
  const tm: Vec3 = [-0.018, -0.068, 0.05];
  const tt: Vec3 = [-0.026, -0.098, 0.05];
  h = sdfSmoothUnion(h, sdCapsule(tb, tm, 0.015, 0.0125), 0.012);
  h = sdfSmoothUnion(h, sdCapsule(tm, tt, 0.0125, 0.0102), 0.008);
  return h;
}

/** Right bare foot SDF in ankle-local space (origin on the ground at the ankle, toes +Z). */
function buildFootSdf(): Sdf {
  let f: Sdf = sdEllipsoid([0, 0.04, 0.055], [0.048, 0.04, 0.105]);
  f = sdfSmoothUnion(f, sdSphere([0, 0.05, -0.035], 0.043), 0.03);
  f = sdfSmoothUnion(f, sdCapsule([0, 0.072, -0.005], [0, 0.052, 0.078], 0.044, 0.039), 0.03);
  f = sdfSmoothUnion(f, sdCapsule([0, 0.065, -0.012], [0, 0.125, -0.004], 0.038, 0.036), 0.028);
  f = sdfSmoothUnion(f, sdEllipsoid([0, 0.03, 0.145], [0.051, 0.029, 0.056]), 0.028); // forefoot
  // Flat sole.
  f = sdfSmoothIntersect(f, (x, y, z) => 0.002 - y, 0.008);
  return f;
}

export interface HumanoidOptions extends HumanoidLandmarkOptions {
  /** Body sampling resolution along its longest axis (default 104). */
  resolution?: number;
  /** Head sampling resolution along its longest axis (default 42). */
  headResolution?: number;
  /** Hand sampling resolution along its longest axis (default 28). */
  handResolution?: number;
  /** Foot sampling resolution along its longest axis (default 30). */
  footResolution?: number;
}

export interface HumanoidBase {
  landmarks: HumanoidLandmarks;
  /** Head only (neck stub lives on the body). */
  head: Geometry;
  /** Torso + neck + arms to the wrist + legs to the ankle, sculpted as one smooth body. */
  body: Geometry;
  /** Both hands, posed with the arms. */
  hands: Geometry;
  /** Both bare feet on the ground. */
  feet: Geometry;
}

/**
 * Sculpt a complete humanoid mannequin from blended SDF primitives.
 * Returns named world-space geometries + landmarks used to place garments/gear.
 */
export function humanoidBase(opts: HumanoidOptions = {}): HumanoidBase {
  const lm = humanoidLandmarks(opts);
  const k = lm.height / 1.8;
  const bodyRes = opts.resolution ?? 104;
  const headRes = opts.headResolution ?? 42;
  const handRes = opts.handResolution ?? 28;
  const footRes = opts.footResolution ?? 30;
  for (const [label, v] of [["resolution", bodyRes], ["headResolution", headRes], ["handResolution", handRes], ["footResolution", footRes]] as const) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 8 || v > 220) {
      throw new Error(`humanoidBase: ${label} must be a finite number between 8 and 220`);
    }
  }

  // Body (canonical 1.8 m scale), bounds derived from the arm pose.
  const a = lm.armAngle;
  const wrX = 0.205 + 0.57 * Math.sin(a);
  const xr = Math.max(0.36, wrX + 0.085);
  const bodySdf = buildBodySdf(lm);
  let body = sdfMesh(bodySdf, { min: [-xr, -0.01, -0.2], max: [xr, 1.67, 0.24], resolution: bodyRes });

  // Head.
  let head = sdfMesh(buildHeadSdf(), { min: [-0.11, 1.56, -0.11], max: [0.11, 1.83, 0.14], resolution: headRes });

  // Right hand in wrist-local space -> posed -> mirrored for the left.
  const handLocal = sdfMesh(buildHandSdf(), { min: [-0.065, -0.215, -0.07], max: [0.045, 0.06, 0.09], resolution: handRes });
  const wristCanon: Vec3 = [lm.wristR[0] / k, lm.wristR[1] / k, lm.wristR[2] / k];
  const handR = transformGeometry(handLocal, { pos: wristCanon, rot: [0, 0, a] });
  let hands = mirrorGeometry(handR, "x");

  // Right foot -> placed under the right ankle -> mirrored for the left.
  const footLocal = sdfMesh(buildFootSdf(), { min: [-0.075, -0.012, -0.1], max: [0.075, 0.16, 0.22], resolution: footRes });
  const footR = transformGeometry(footLocal, { pos: [0.1, 0.0, 0.0] });
  let feet = mirrorGeometry(footR, "x");

  if (Math.abs(k - 1) > 1e-9) {
    const s = { scale: k };
    body = transformGeometry(body, s);
    head = transformGeometry(head, s);
    hands = transformGeometry(hands, s);
    feet = transformGeometry(feet, s);
  }
  return { landmarks: lm, head, body, hands, feet };
}

// ---------------------------------------------------------------------------
// Folds (deterministic procedural wrinkle displacement)
// ---------------------------------------------------------------------------

export interface FoldOptions {
  /** Peak displacement in metres (default 0.006). */
  amplitude?: number;
  /** Spatial frequency in radians per metre (default 34). */
  frequency?: number;
  /** Integer seed offset (default 1). */
  seed?: number;
  /** Compression axis; wrinkles stack across this axis (default "y"). */
  axis?: "x" | "y" | "z";
  /** Mix of fine irregular noise 0..1 (default 0.3). */
  noise?: number;
  /** Optional 0..1 amplitude mask by position. */
  mask?: (p: Vec3) => number;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const fx = x - x0, fy = y - y0, fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c000 = hash3(x0, y0, z0, seed), c100 = hash3(x0 + 1, y0, z0, seed);
  const c010 = hash3(x0, y0 + 1, z0, seed), c110 = hash3(x0 + 1, y0 + 1, z0, seed);
  const c001 = hash3(x0, y0, z0 + 1, seed), c101 = hash3(x0 + 1, y0, z0 + 1, seed);
  const c011 = hash3(x0, y0 + 1, z0 + 1, seed), c111 = hash3(x0 + 1, y0 + 1, z0 + 1, seed);
  return l(l(l(c000, c100, sx), l(c010, c110, sx), sy), l(l(c001, c101, sx), l(c011, c111, sx), sy), sz);
}

/** Deterministic cloth fold displacement (metres, signed) for a point in space. */
export function foldDisplacement(p: Vec3, opts: FoldOptions = {}): number {
  const amp = opts.amplitude ?? 0.006;
  const freq = opts.frequency ?? 34;
  const seed = opts.seed ?? 1;
  const axis = opts.axis ?? "y";
  const noiseMix = opts.noise ?? 0.3;
  if (!Number.isFinite(amp)) throw new Error("foldDisplacement: amplitude must be finite");
  if (!Number.isFinite(freq) || freq <= 0) throw new Error("foldDisplacement: frequency must be positive");
  if (!(noiseMix >= 0 && noiseMix <= 2)) throw new Error("foldDisplacement: noise must be between 0 and 2");
  const ai = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const coords = [p[0], p[1], p[2]];
  const t = coords[ai] * freq;
  // Wobble so folds are not perfectly parallel.
  const j = (ai + 1) % 3, k = (ai + 2) % 3;
  const wob = 1.35 * Math.sin((coords[j] * 0.6 + coords[k] * 0.4) * freq * 0.23 + seed * 1.7)
    + 1.1 * (noise3(coords[0] * freq * 0.35 + 3.1, coords[1] * freq * 0.35 + 7.7, coords[2] * freq * 0.35 + seed, seed) - 0.5);
  const ridge = Math.sin(t + wob);
  const fine = noise3(coords[0] * freq * 0.72 + 11, coords[1] * freq * 0.72 + 5, coords[2] * freq * 0.72 + 2, seed + 17) - 0.5;
  let v = amp * (0.74 * ridge + noiseMix * 1.1 * fine);
  if (opts.mask) v *= opts.mask(p);
  return v;
}

// ---------------------------------------------------------------------------
// Garments
// ---------------------------------------------------------------------------

export interface GarmentShellOptions {
  /** Gap from the base surface to the inner cloth face in metres (default 0.012). */
  offset?: number;
  /** Cloth thickness in metres; 0 keeps a single-sided shell (default 0.004). */
  thickness?: number;
  /** Keep triangles whose displaced centroid satisfies this predicate (default all). */
  keep?: (p: Vec3, n: Vec3) => boolean;
  /** Wrinkle displacement (false/omitted = smooth cloth). */
  folds?: FoldOptions | false;
}

/**
 * Body-hugging cloth shell: offsets a base surface along its normals, adds
 * procedural fold displacement, cuts out the kept region and optionally
 * solidifies to fabric thickness (with edge rims). UVs stay continuous with
 * the base (1 UV = 1 m), so woven maps drape with the cloth.
 */
export function garmentShell(base: Geometry, opts: GarmentShellOptions = {}): Geometry {
  const offset = opts.offset ?? 0.012;
  const thickness = opts.thickness ?? 0.004;
  if (!Number.isFinite(offset) || offset < 0) throw new Error("garmentShell: offset must be a finite number >= 0");
  if (!Number.isFinite(thickness) || thickness < 0) throw new Error("garmentShell: thickness must be a finite number >= 0");
  const P = base.positions, N = base.normals, I = base.indices;
  const vCount = P.length / 3;
  if (vCount === 0 || I.length === 0) throw new Error("garmentShell: base geometry is empty");
  const baseUv = ensureGeometryUv(base);
  const outerOff = offset + thickness / 2;
  const pos = new Float32Array(vCount * 3);
  for (let v = 0; v < vCount; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    let nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-12) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 1; nz = 0; }
    let d = outerOff;
    if (opts.folds) d += foldDisplacement([px, py, pz], opts.folds);
    pos[v * 3] = px + nx * d;
    pos[v * 3 + 1] = py + ny * d;
    pos[v * 3 + 2] = pz + nz * d;
  }
  // Filter triangles by keep predicate on displaced centroid.
  const idx: number[] = [];
  const keep = opts.keep;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (keep) {
      const cx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
      const cy = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
      const cz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
      const nx = (N[a * 3] + N[b * 3] + N[c * 3]) / 3;
      const ny = (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) / 3;
      const nz = (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]) / 3;
      if (!keep([cx, cy, cz], [nx, ny, nz])) continue;
    }
    idx.push(a, b, c);
  }
  if (idx.length === 0) throw new Error("garmentShell: keep predicate removed every triangle");
  const nrm = smoothNormals(pos, idx);
  let g = buildGeometry({ positions: pos, normals: nrm, indices: idx, uv: baseUv }, true);
  if (thickness > 0) g = solidifyGeometry(g, thickness);
  return g;
}

export interface GarmentProfilePoint {
  /** Height in metres. */
  y: number;
  /** Ellipse radius along X. */
  rx: number;
  /** Ellipse radius along Z. */
  rz: number;
  /** Optional centre offset X (default 0). */
  cx?: number;
  /** Optional centre offset Z (default 0). */
  cz?: number;
}

export interface GarmentTubeOptions {
  /** Cross-section rings ordered bottom -> top (at least 2). */
  profile: GarmentProfilePoint[];
  /** Angular segments around the tube (default 32). */
  segments?: number;
  /** Start angle in radians measured from +Z toward +X (default 0 = front). */
  arcStart?: number;
  /** Arc length in radians (default TAU; use < TAU for open/cut garments). */
  arcLength?: number;
  folds?: FoldOptions | false;
  /** Cloth thickness in metres (0 = single-sided, default 0). */
  thickness?: number;
  /** Cap the top/bottom openings with fans (default false). */
  capTop?: boolean;
  capBottom?: boolean;
}

/**
 * Lofted elliptical garment tube (sleeves, pant legs, tunic bodies, waistbands,
 * collars). Angle 0 points to +Z (front); +angle sweeps toward +X. Folds push
 * the surface radially. UVs: u = arc length in metres, v = profile arc length.
 */
export function garmentTube(opts: GarmentTubeOptions): Geometry {
  const prof = opts.profile;
  if (!Array.isArray(prof) || prof.length < 2) throw new Error("garmentTube: profile needs at least 2 points");
  for (let i = 0; i < prof.length; i++) {
    const p = prof[i];
    if (!p || typeof p !== "object") throw new Error(`garmentTube: profile[${i}] must be an object`);
    for (const key of ["y", "rx", "rz"] as const) {
      if (typeof p[key] !== "number" || !Number.isFinite(p[key])) throw new Error(`garmentTube: profile[${i}].${key} must be finite`);
    }
    if (p.rx < 0 || p.rz < 0 || (p.rx === 0 && p.rz === 0)) throw new Error(`garmentTube: profile[${i}] radii must be non-negative and not both zero`);
    if ((p.cx !== undefined && !Number.isFinite(p.cx)) || (p.cz !== undefined && !Number.isFinite(p.cz))) {
      throw new Error(`garmentTube: profile[${i}] centre offsets must be finite`);
    }
  }
  const seg = Math.floor(opts.segments ?? 32);
  if (!Number.isInteger(seg) || seg < 3 || seg > 256) throw new Error("garmentTube: segments must be an integer between 3 and 256");
  const arcStart = opts.arcStart ?? 0;
  const arcLen = opts.arcLength ?? TAU;
  if (!Number.isFinite(arcStart) || !Number.isFinite(arcLen) || arcLen <= 0 || arcLen > TAU + 1e-9) {
    throw new Error("garmentTube: arcStart must be finite and arcLength must be in (0, TAU]");
  }
  const thickness = opts.thickness ?? 0;
  if (!Number.isFinite(thickness) || thickness < 0) throw new Error("garmentTube: thickness must be finite and >= 0");
  const rows = prof.length;
  const cols = seg + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let meanR = 0;
  for (const p of prof) meanR += (p.rx + p.rz) / 2;
  meanR /= rows;
  // Profile arc length for V.
  const arc: number[] = [0];
  for (let r = 1; r < rows; r++) {
    const dy = prof[r].y - prof[r - 1].y;
    const dr = ((prof[r].rx + prof[r].rz) - (prof[r - 1].rx + prof[r - 1].rz)) / 2;
    arc.push(arc[r - 1] + Math.hypot(dy, dr));
  }
  for (let r = 0; r < rows; r++) {
    const p = prof[r];
    const cx = p.cx ?? 0, cz = p.cz ?? 0;
    for (let c = 0; c < cols; c++) {
      const th = arcStart + (c / seg) * arcLen;
      const st = Math.sin(th), ct = Math.cos(th);
      let x = cx + p.rx * st;
      const y = p.y;
      let z = cz + p.rz * ct;
      if (opts.folds) {
        const d = foldDisplacement([x, y, z], opts.folds);
        x += st * d; z += ct * d;
      }
      pos.push(x, y, z);
      uv.push((th - arcStart) * meanR, arc[r]);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < seg; c++) {
      const a = r * cols + c, b = (r + 1) * cols + c, cc = (r + 1) * cols + c + 1, d = r * cols + c + 1;
      idx.push(a, d, cc, a, cc, b);
    }
  }
  // Caps (fans from ring centre).
  const addCap = (r: number, up: boolean): void => {
    const p = prof[r];
    const cx = p.cx ?? 0, cz = p.cz ?? 0;
    const center = pos.length / 3;
    pos.push(cx, p.y, cz);
    uv.push(0, arc[r]);
    for (let c = 0; c < seg; c++) {
      const v0 = r * cols + c, v1 = r * cols + c + 1;
      if (up) idx.push(center, v1, v0);
      else idx.push(center, v0, v1);
    }
  };
  if (opts.capTop) addCap(rows - 1, true);
  if (opts.capBottom) addCap(0, false);
  let g = buildGeometry({ positions: pos, normals: smoothNormals(pos, idx), indices: idx, uv }, true);
  if (thickness > 0) g = solidifyGeometry(g, thickness);
  return g;
}

/** Build a garment profile from a radius function over [y0, y1] (bottom -> top). */
export function garmentProfile(
  y0: number,
  y1: number,
  steps: number,
  radius: (t: number) => [number, number],
  center?: (t: number) => [number, number],
): GarmentProfilePoint[] {
  if (!Number.isFinite(y0) || !Number.isFinite(y1) || y1 === y0) throw new Error("garmentProfile: y0 and y1 must be distinct finite numbers");
  if (!Number.isInteger(steps) || steps < 1 || steps > 128) throw new Error("garmentProfile: steps must be an integer between 1 and 128");
  const out: GarmentProfilePoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [rx, rz] = radius(t);
    const c = center ? center(t) : [0, 0];
    out.push({ y: y0 + (y1 - y0) * t, rx, rz, cx: c[0], cz: c[1] });
  }
  return out;
}

export interface ClothPanelOptions {
  /** Width at the top edge in metres. */
  width: number;
  /** Panel height in metres. */
  height: number;
  /** Grid segments [across, down] (default [14, 12]). */
  segments?: [number, number];
  /** Bottom width multiplier (default 1). */
  taper?: number;
  /** Wrap the panel around a vertical cylinder of this radius (bulging +Z, sides curving back). */
  curveRadius?: number;
  /** Forward drape bulge at the bottom centre in metres (default 0). */
  drape?: number;
  folds?: FoldOptions | false;
  /** Fabric thickness (default 0.003; 0 = single-sided). */
  thickness?: number;
  /** Hang from the top edge (default) or centre the panel on the origin. */
  origin?: "top" | "center";
}

/**
 * Draped rectangular cloth panel: optional cylindrical wrap toward the body,
 * taper, sag/drape and folds with real thickness. Useful for chest/back
 * panels, flaps, skirts and capes. UVs: u across (m), v down (m).
 */
export function clothPanel(opts: ClothPanelOptions): Geometry {
  const width = opts.width, height = opts.height;
  if (!(width > 0) || !(height > 0)) throw new Error("clothPanel: width and height must be positive");
  const [su, sv] = opts.segments ?? [14, 12];
  if (!Number.isInteger(su) || !Number.isInteger(sv) || su < 1 || sv < 1 || su > 128 || sv > 128) {
    throw new Error("clothPanel: segments must be two integers between 1 and 128");
  }
  const taper = opts.taper ?? 1;
  if (!(taper > 0)) throw new Error("clothPanel: taper must be positive");
  const R = opts.curveRadius ?? 0;
  if (R !== 0 && !(Math.abs(R) > 1e-6)) throw new Error("clothPanel: curveRadius must be non-zero when set");
  const drape = opts.drape ?? 0;
  const thickness = opts.thickness ?? 0.003;
  if (!Number.isFinite(drape)) throw new Error("clothPanel: drape must be finite");
  if (!(thickness >= 0)) throw new Error("clothPanel: thickness must be >= 0");
  const top = opts.origin !== "center";
  const cols = su + 1, rows = sv + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j < rows; j++) {
    const v = j / sv;
    const w = width * (1 + (taper - 1) * v);
    const y = top ? -v * height : (0.5 - v) * height;
    for (let i = 0; i < cols; i++) {
      const u = i / su;
      const lx = (u - 0.5) * w;
      let x = lx, z = 0;
      if (R !== 0) {
        const ang = lx / R;
        x = R * Math.sin(ang);
        z = R * (Math.cos(ang) - 1);
      }
      let nx = R !== 0 ? Math.sin(lx / R) : 0;
      let nz = R !== 0 ? Math.cos(lx / R) : 1;
      z += drape * v * v * (0.65 + 0.35 * Math.cos((u - 0.5) * Math.PI));
      if (opts.folds) {
        const d = foldDisplacement([x, y, z], opts.folds);
        z += nz * d;
        x += nx * d;
      }
      pos.push(x, y, z);
      uv.push(u * width, v * height);
    }
  }
  for (let j = 0; j < sv; j++) {
    for (let i = 0; i < su; i++) {
      const a = j * cols + i, b = j * cols + i + 1, c = (j + 1) * cols + i + 1, d = (j + 1) * cols + i;
      idx.push(a, b, c, a, c, d);
    }
  }
  const nrm = smoothNormals(pos, idx);
  let g = buildGeometry({ positions: pos, normals: nrm, indices: idx, uv }, true);
  if (thickness > 0) g = solidifyGeometry(g, thickness);
  return g;
}

export interface CollarOptions {
  /** Bottom centre of the collar (default [0, 0, 0]). */
  center?: Vec3;
  /** Bottom ellipse radii (default rx 0.085, rz 0.08). */
  rx?: number;
  rz?: number;
  /** Collar height in metres (default 0.055). */
  height?: number;
  /** Top radius multiplier (default 1.18). */
  flare?: number;
  /** Front opening angle in radians (default 0 = closed ring). */
  gap?: number;
  segments?: number;
  thickness?: number;
  folds?: FoldOptions | false;
}

/** Stand collar (ring/partial ring) wrapping a neck: lofted elliptical band. */
export function collar(opts: CollarOptions = {}): Geometry {
  const c = opts.center ?? [0, 0, 0];
  if (!Array.isArray(c) || c.length !== 3 || !c.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error("collar: center must be three finite numbers");
  }
  const rx = opts.rx ?? 0.085, rz = opts.rz ?? 0.08;
  if (!(rx > 0) || !(rz > 0)) throw new Error("collar: rx and rz must be positive");
  const height = opts.height ?? 0.055;
  if (!(height > 0)) throw new Error("collar: height must be positive");
  const flare = opts.flare ?? 1.18;
  if (!(flare > 0)) throw new Error("collar: flare must be positive");
  const gap = opts.gap ?? 0;
  if (!Number.isFinite(gap) || gap < 0 || gap >= TAU) throw new Error("collar: gap must be in [0, TAU)");
  const arcLen = TAU - gap;
  const profile: GarmentProfilePoint[] = [
    { y: c[1], rx: rx, rz: rz, cx: c[0], cz: c[2] },
    { y: c[1] + height * 0.5, rx: rx * (1 + (flare - 1) * 0.45), rz: rz * (1 + (flare - 1) * 0.45), cx: c[0], cz: c[2] },
    { y: c[1] + height, rx: rx * flare, rz: rz * flare, cx: c[0], cz: c[2] },
  ];
  return garmentTube({
    profile,
    segments: opts.segments ?? 28,
    arcStart: c && gap > 0 ? gap / 2 : 0,
    arcLength: arcLen,
    thickness: opts.thickness ?? 0.005,
    folds: opts.folds ?? false,
  });
}
