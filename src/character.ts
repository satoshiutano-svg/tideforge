// Character layer: SDF-sculpted humanoid (head, body, hands, feet), FK/IK
// posing, garment generators (body-offset cloth shells with folds, lofted
// elliptical tubes, draped panels, collars) and body-region masks for cloth.
// Pure code + deterministic. Character stands at the origin, metres, +Y up,
// facing +Z. Canonical height 1.80 m; R side = +X, L side = -X.

import type { Geometry } from "./geometry.ts";
import { ensureGeometryUv, mergeGeometries, smoothNormals, sphere, transformGeometry } from "./geometry.ts";
import { buildGeometry } from "./mesh-ops.ts";
import { mirrorGeometry, solidifyGeometry } from "./mesh-ops.ts";
import {
  TAU, type Quat, type Vec3,
  add, cross, dot, length, normalize, normalizeQuat, quatFromEulerXYZ, quatMultiply, scale, sub,
} from "./core.ts";
import {
  type Sdf, sdBox, sdCapsule, sdEllipsoid, sdfMesh, sdfSmoothIntersect, sdfSmoothSubtract,
  sdfSmoothUnion, sdSphere, sdfTransform,
} from "./sdf.ts";

const IDENTITY_Q: Quat = [0, 0, 0, 1];

// ---------------------------------------------------------------------------
// Posing: FK + analytic two-bone arm IK
// ---------------------------------------------------------------------------

export interface HandTarget {
  /** Wrist target position in pre-ground canonical world space (metres). */
  wrist: Vec3;
  /** Direction hint pointing toward where the elbow should drift (world vector). */
  pole?: Vec3;
  /** Extra wrist rotation relative to the forearm (Euler XYZ radians). */
  wristEuler?: Vec3;
}

/**
 * Joint pose driving the SDF humanoid. All rotations are Euler XYZ radians
 * relative to the parent: arms/legs hang along -Y in their local frames, +Z is
 * forward, +X is the character's right. Arms use either FK (shoulder/elbow/wrist
 * Euler) or analytic two-bone IK (handR/handL wrist targets).
 */
export interface HumanoidPose {
  /** Torso rotation around the waist pivot [0, 1.06, 0.002]; +X = lean forward. */
  torso?: Vec3;
  /** Head rotation relative to the torso around the neck pivot; +X = nod down. */
  head?: Vec3;
  /** Arm FK relative to the torso (defaults to the A-pose: shoulder [0,0,±armAngle]). */
  shoulderR?: Vec3; elbowR?: Vec3; wristR?: Vec3;
  shoulderL?: Vec3; elbowL?: Vec3; wristL?: Vec3;
  /** Arm IK wrist targets in pre-ground space (override shoulder/elbow FK for that arm). */
  handR?: HandTarget; handL?: HandTarget;
  /** Leg FK: hip relative to pelvis, knee relative to thigh (+X bends back), ankle relative to shin. */
  hipR?: Vec3; kneeR?: Vec3; ankleR?: Vec3;
  hipL?: Vec3; kneeL?: Vec3; ankleL?: Vec3;
  /** Root translation after grounding: [x, y, z] metres (y adds to the grounded height). */
  root?: Vec3;
}

export interface HumanoidLandmarkOptions {
  /** Standing height in metres (default 1.80). */
  height?: number;
  /** A-pose arm angle from straight down in radians (default 0.72 ≈ 41°; 0 = arms down, π/2 = T-pose). */
  armAngle?: number;
  /** Optional dynamic pose (arms/legs/torso/head). */
  pose?: HumanoidPose;
}

/** Rigid frame: maps local coordinates to posed world space (p' = pos + quat * p). */
export interface PoseFrame {
  pos: Vec3;
  quat: Quat;
}

export interface HumanoidFrames {
  /** Canonical-space geometry -> posed world (torso rotation about the waist). */
  torso: PoseFrame;
  /** Canonical-space geometry -> posed world (torso + head rotation about the neck). */
  head: PoseFrame;
  /** Wrist-local frames for the hands (origin at the wrist, fingers -Y). */
  handR: PoseFrame; handL: PoseFrame;
  /** Boot/feet frames (local coordinates: ground y=0 under the ankle, toes +Z). */
  footR: PoseFrame; footL: PoseFrame;
  /** Canonical thigh-space -> posed world (for cargo pockets and leg attachments). */
  thighR: PoseFrame; thighL: PoseFrame;
  /** Canonical knee-space -> posed world (for knee pads; front +Z). */
  kneeR: PoseFrame; kneeL: PoseFrame;
}

export interface HumanoidLandmarks {
  height: number;
  armAngle: number;
  /** True when a pose overrides the default A-pose. */
  posed: boolean;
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
  /** Attachment frames for garments and gear. */
  frames: HumanoidFrames;
}

const POSE_WAIST: Vec3 = [0, 1.12, 0.004];
const POSE_NECK: Vec3 = [0, 1.565, -0.004];
const HEAD_CENTER_CANON: Vec3 = [0, 1.705, 0.006];
const HEAD_TOP_CANON: Vec3 = [0, 1.822, 0.006];
const UPPER_ARM_LEN = 0.30;
const FOREARM_LEN = 0.27;
const ANKLE_HEIGHT = 0.105;
// Canonical rest skeleton landmarks (right side); the left side mirrors x.
const HIP_CANON: Vec3 = [0.092, 0.895, 0];
const KNEE_CANON: Vec3 = [0.102, 0.505, 0.012];
const ANKLE_CANON: Vec3 = [0.1, 0.105, -0.005];
const THIGH_LEN = Math.hypot(KNEE_CANON[0] - HIP_CANON[0], KNEE_CANON[1] - HIP_CANON[1], KNEE_CANON[2] - HIP_CANON[2]);
const SHIN_LEN = Math.hypot(ANKLE_CANON[0] - KNEE_CANON[0], ANKLE_CANON[1] - KNEE_CANON[1], ANKLE_CANON[2] - KNEE_CANON[2]);
/** Knee pad origin sits this far in front (+Z) of the knee joint in rest space. */
const KNEE_PAD_OFFSET: Vec3 = [0, 0, 0.083];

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

function poseVec3(v: unknown, name: string, fallback: Vec3): Vec3 {
  if (v === undefined) return fallback;
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error(`humanoid pose: ${name} must be three finite numbers [x, y, z]`);
  }
  return [v[0], v[1], v[2]];
}

function assertPose(pose: HumanoidPose | undefined): HumanoidPose {
  if (pose === undefined) return {};
  if (!pose || typeof pose !== "object" || Array.isArray(pose)) throw new Error("humanoid pose: must be an object");
  for (const key of ["torso", "head", "shoulderR", "elbowR", "wristR", "shoulderL", "elbowL", "wristL", "hipR", "kneeR", "ankleR", "hipL", "kneeL", "ankleL", "root"] as const) {
    poseVec3((pose as Record<string, unknown>)[key], key, [0, 0, 0]);
  }
  for (const key of ["handR", "handL"] as const) {
    const t = pose[key];
    if (t === undefined) continue;
    if (!t || typeof t !== "object") throw new Error(`humanoid pose: ${key} must be { wrist, pole?, wristEuler? }`);
    poseVec3(t.wrist, `${key}.wrist`, [0, 0, 0]);
    poseVec3(t.pole, `${key}.pole`, [0, 0, 0]);
    poseVec3(t.wristEuler, `${key}.wristEuler`, [0, 0, 0]);
  }
  return pose;
}

function qRot(q: Quat, v: Vec3): Vec3 {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}

function frameMul(a: PoseFrame, b: PoseFrame): PoseFrame {
  return { pos: add(a.pos, qRot(a.quat, b.pos)), quat: normalizeQuat(quatMultiply(a.quat, b.quat)) };
}

function frameAboutPivot(pivot: Vec3, q: Quat): PoseFrame {
  return { pos: sub(pivot, qRot(q, pivot)), quat: q };
}

/** Apply a pose frame to a point (p' = pos + quat * p). */
export function applyPoseFrame(frame: PoseFrame, p: Vec3): Vec3 {
  return add(frame.pos, qRot(frame.quat, p));
}

/** Quaternion from orthonormal basis vectors (columns: local X, Y, Z in world). */
export function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const m00 = x[0], m10 = x[1], m20 = x[2];
  const m01 = y[0], m11 = y[1], m21 = y[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const trace = m00 + m11 + m22;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s;
  }
  return normalizeQuat([qx, qy, qz, qw]);
}

/** Quaternion rotating unit vector `from` onto unit vector `to` (shortest arc). */
export function quatFromTo(from: Vec3, to: Vec3): Quat {
  const a = normalize(from), b = normalize(to);
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    let axis = cross(a, [1, 0, 0]);
    if (length(axis) < 1e-6) axis = cross(a, [0, 1, 0]);
    return normalizeQuat([...normalize(axis), 0]);
  }
  const c = cross(a, b);
  return normalizeQuat([c[0], c[1], c[2], 1 + d]);
}

/** Quaternion for an axis-angle rotation (axis need not be unit). */
export function quatAxisAngle(axis: Vec3, angle: number): Quat {
  const n = normalize(axis);
  const s = Math.sin(angle / 2);
  return normalizeQuat([n[0] * s, n[1] * s, n[2] * s, Math.cos(angle / 2)]);
}

function conjQuat(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** Normalized linear blend between two unit quaternions (shortest arc). */
function nlerpQuat(a: Quat, b: Quat, t: number): Quat {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -t : t;
  return normalizeQuat([a[0] * (1 - s) + b[0] * s, a[1] * (1 - s) + b[1] * s, a[2] * (1 - s) + b[2] * s, a[3] * (1 - s) + b[3] * s]);
}

function sideVec(v: Vec3, side: 1 | -1): Vec3 {
  return side === 1 ? v : [-v[0], v[1], v[2]];
}

interface ArmSolve {
  shoulder: Vec3; elbow: Vec3; wrist: Vec3;
  upperQ: Quat; foreQ: Quat; handQ: Quat;
  handFrame: PoseFrame;
}

function solveArm(side: 1 | -1, torsoRel: PoseFrame, armAngle: number, pose: HumanoidPose): ArmSolve {
  const shoulder = applyPoseFrame(torsoRel, [side * 0.205, 1.462, 0]);
  const target = side === 1 ? pose.handR : pose.handL;
  let elbow: Vec3, wrist: Vec3, upperQ: Quat, foreQ: Quat, handQ: Quat;
  if (target) {
    const toT = sub(target.wrist, shoulder);
    let dist = length(toT);
    if (dist < 1e-6) { dist = 1e-6; }
    const u = scale(toT, 1 / dist);
    const dClamped = Math.min(UPPER_ARM_LEN + FOREARM_LEN - 0.002, Math.max(Math.abs(UPPER_ARM_LEN - FOREARM_LEN) + 0.002, dist));
    wrist = add(shoulder, scale(u, dClamped));
    const along = (UPPER_ARM_LEN * UPPER_ARM_LEN - FOREARM_LEN * FOREARM_LEN + dClamped * dClamped) / (2 * dClamped);
    const h = Math.sqrt(Math.max(0, UPPER_ARM_LEN * UPPER_ARM_LEN - along * along));
    const pole = target.pole ?? [side * 0.45, -1, -0.35];
    let pdir = sub(pole, scale(u, dot(pole, u)));
    if (length(pdir) < 1e-6) pdir = sub([side * 0.2, -1, -0.2], scale(u, dot([side * 0.2, -1, -0.2], u)));
    if (length(pdir) < 1e-6) pdir = [side, 0, 0];
    elbow = add(add(shoulder, scale(u, along)), scale(normalize(pdir), h));
    const dir1 = normalize(sub(elbow, shoulder));
    const dir2 = normalize(sub(wrist, elbow));
    // Hinge axis from the bend plane; falls back to the torso X axis when straight.
    let lx = cross(dir2, dir1);
    if (length(lx) < 1e-4) lx = qRot(torsoRel.quat, [1, 0, 0]);
    lx = normalize(lx);
    const ly1 = scale(dir1, -1);
    const lz1 = normalize(cross(lx, ly1));
    lx = normalize(cross(ly1, lz1));
    upperQ = quatFromBasis(lx, ly1, lz1);
    const ly2 = scale(dir2, -1);
    const lz2 = normalize(cross(lx, ly2));
    const lx2 = normalize(cross(ly2, lz2));
    foreQ = quatFromBasis(lx2, ly2, lz2);
    handQ = normalizeQuat(quatMultiply(foreQ, quatFromEulerXYZ(target.wristEuler ?? [0, 0, 0])));
  } else {
    const shE = side === 1 ? (pose.shoulderR ?? [0, 0, armAngle]) : (pose.shoulderL ?? [0, 0, -armAngle]);
    const elE = side === 1 ? (pose.elbowR ?? [0, 0, 0]) : (pose.elbowL ?? [0, 0, 0]);
    const wrE = side === 1 ? (pose.wristR ?? [0, 0, 0]) : (pose.wristL ?? [0, 0, 0]);
    upperQ = normalizeQuat(quatMultiply(torsoRel.quat, quatFromEulerXYZ(shE)));
    elbow = add(shoulder, qRot(upperQ, [0, -UPPER_ARM_LEN, 0]));
    foreQ = normalizeQuat(quatMultiply(upperQ, quatFromEulerXYZ(elE)));
    wrist = add(elbow, qRot(foreQ, [0, -FOREARM_LEN, 0]));
    handQ = normalizeQuat(quatMultiply(foreQ, quatFromEulerXYZ(wrE)));
  }
  return { shoulder, elbow, wrist, upperQ, foreQ, handQ, handFrame: { pos: wrist, quat: handQ } };
}

interface LegSolve {
  hip: Vec3; knee: Vec3; ankle: Vec3;
  thighQ: Quat; shinQ: Quat; footQ: Quat;
  footFrame: PoseFrame; thighFrame: PoseFrame; kneeFrame: PoseFrame;
}

function solveLeg(side: 1 | -1, pose: HumanoidPose): LegSolve {
  const hipCanon = sideVec(HIP_CANON, side);
  const kneeCanon = sideVec(KNEE_CANON, side);
  const ankleCanon = sideVec(ANKLE_CANON, side);
  // Rest orientations of the thigh/shin so zero pose reproduces the canonical landmarks.
  const restThigh = quatFromTo([0, -1, 0], normalize(sub(kneeCanon, hipCanon)));
  const restShinWorld = quatFromTo([0, -1, 0], normalize(sub(ankleCanon, kneeCanon)));
  const restShinRel = normalizeQuat(quatMultiply(conjQuat(restThigh), restShinWorld));
  const restFootRel = conjQuat(restShinWorld);
  const hipE = poseVec3(side === 1 ? pose.hipR : pose.hipL, side === 1 ? "hipR" : "hipL", [0, 0, 0]);
  const kneeE = poseVec3(side === 1 ? pose.kneeR : pose.kneeL, side === 1 ? "kneeR" : "kneeL", [0, 0, 0]);
  const ankleE = poseVec3(side === 1 ? pose.ankleR : pose.ankleL, side === 1 ? "ankleR" : "ankleL", [0, 0, 0]);
  const hip = hipCanon;
  const thighQ = normalizeQuat(quatMultiply(restThigh, quatFromEulerXYZ(hipE)));
  const knee = add(hip, qRot(thighQ, [0, -THIGH_LEN, 0]));
  const shinQ = normalizeQuat(quatMultiply(thighQ, quatMultiply(restShinRel, quatFromEulerXYZ(kneeE))));
  const ankle = add(knee, qRot(shinQ, [0, -SHIN_LEN, 0]));
  const footQ = normalizeQuat(quatMultiply(shinQ, quatMultiply(restFootRel, quatFromEulerXYZ(ankleE))));
  const footFrame: PoseFrame = { pos: sub(ankle, qRot(footQ, [0, ANKLE_HEIGHT, 0])), quat: footQ };
  // Thigh frame: canonical rest-space points around the thigh follow the hip rotation about the hip joint.
  const thighDelta = normalizeQuat(quatMultiply(thighQ, conjQuat(restThigh)));
  const thighFrame: PoseFrame = { pos: sub(hip, qRot(thighDelta, hipCanon)), quat: thighDelta };
  // Knee pad frame: maps the canonical pad position (front of the knee) and follows half the knee bend.
  const shinDelta = normalizeQuat(quatMultiply(shinQ, conjQuat(restShinWorld)));
  const padDelta = nlerpQuat(thighDelta, shinDelta, 0.5);
  const kneeFrame: PoseFrame = { pos: add(knee, qRot(padDelta, KNEE_PAD_OFFSET)), quat: padDelta };
  return { hip, knee, ankle, thighQ, shinQ, footQ, footFrame, thighFrame, kneeFrame };
}

interface SolvedHumanoid {
  landmarks: HumanoidLandmarks;
  k: number;
  armAngle: number;
  torsoRel: PoseFrame; // canonical -> posed (unshifted, canonical scale)
  headRel: PoseFrame;
  shift: Vec3;
  armR: ArmSolve; armL: ArmSolve;
  legR: LegSolve; legL: LegSolve;
  armRF: ArmSolve; armLF: ArmSolve; // shifted world copies
  legRF: LegSolve; legLF: LegSolve;
  headFrame: PoseFrame; // canonical -> posed world (shifted)
}

function solveHumanoid(opts: HumanoidLandmarkOptions): SolvedHumanoid {
  const height = assertHeight(opts.height);
  const armAngle = assertArmAngle(opts.armAngle);
  const pose = assertPose(opts.pose);
  const k = height / 1.8;
  const posed = opts.pose !== undefined;

  const torsoQ = quatFromEulerXYZ(poseVec3(pose.torso, "torso", [0, 0, 0]));
  const torsoRel = frameAboutPivot(POSE_WAIST, torsoQ);
  const headQ = quatFromEulerXYZ(poseVec3(pose.head, "head", [0, 0, 0]));
  const headRel = frameMul(torsoRel, frameAboutPivot(POSE_NECK, headQ));

  const armR = solveArm(1, torsoRel, armAngle, pose);
  const armL = solveArm(-1, torsoRel, armAngle, pose);
  const legR = solveLeg(1, pose);
  const legL = solveLeg(-1, pose);

  // Ground the soles: test sole contact points in local boot space.
  const solePts: Vec3[] = [[-0.05, 0, -0.09], [0.05, 0, -0.09], [-0.05, 0, 0.2], [0.05, 0, 0.2], [0, 0, 0.215], [0, 0, -0.1]];
  let minY = Infinity;
  for (const leg of [legR, legL]) {
    for (const p of solePts) {
      const w = applyPoseFrame(leg.footFrame, p);
      if (w[1] < minY) minY = w[1];
    }
  }
  const rootOff = poseVec3(pose.root, "root", [0, 0, 0]);
  const shift: Vec3 = [rootOff[0], -minY + rootOff[1], rootOff[2]];

  const shiftFrame = (f: PoseFrame): PoseFrame => ({ pos: add(f.pos, shift), quat: f.quat });
  const shiftArm = (a: ArmSolve): ArmSolve => ({
    ...a,
    shoulder: add(a.shoulder, shift),
    elbow: add(a.elbow, shift),
    wrist: add(a.wrist, shift),
    handFrame: shiftFrame(a.handFrame),
  });
  const shiftLeg = (l: LegSolve): LegSolve => ({
    ...l,
    hip: add(l.hip, shift),
    knee: add(l.knee, shift),
    ankle: add(l.ankle, shift),
    footFrame: shiftFrame(l.footFrame),
    thighFrame: shiftFrame(l.thighFrame),
    kneeFrame: shiftFrame(l.kneeFrame),
  });
  const armRF = shiftArm(armR), armLF = shiftArm(armL);
  const legRF = shiftLeg(legR), legLF = shiftLeg(legL);
  const torsoShifted = shiftFrame(torsoRel);
  const headShifted = shiftFrame(headRel);

  const sc = (p: Vec3): Vec3 => [p[0] * k, p[1] * k, p[2] * k];
  const scFrame = (f: PoseFrame): PoseFrame => ({ pos: sc(f.pos), quat: f.quat });
  const landmarks: HumanoidLandmarks = {
    height,
    armAngle,
    posed,
    head: sc(applyPoseFrame(headShifted, HEAD_CENTER_CANON)),
    headTop: sc(applyPoseFrame(headShifted, HEAD_TOP_CANON))[1],
    neckBase: sc(applyPoseFrame(torsoShifted, [0, 1.5, -0.005])),
    shoulderL: sc(armLF.shoulder), shoulderR: sc(armRF.shoulder),
    elbowL: sc(armLF.elbow), elbowR: sc(armRF.elbow),
    wristL: sc(armLF.wrist), wristR: sc(armRF.wrist),
    chest: sc(applyPoseFrame(torsoShifted, [0, 1.34, 0.005])),
    waist: sc(applyPoseFrame(torsoShifted, POSE_WAIST)),
    pelvis: sc(add([0, 0.965, 0], shift)),
    hipL: sc(legLF.hip), hipR: sc(legRF.hip),
    kneeL: sc(legLF.knee), kneeR: sc(legRF.knee),
    ankleL: sc(legLF.ankle), ankleR: sc(legRF.ankle),
    frames: {
      torso: scFrame(torsoShifted),
      head: scFrame(headShifted),
      handR: scFrame(armRF.handFrame), handL: scFrame(armLF.handFrame),
      footR: scFrame(legRF.footFrame), footL: scFrame(legLF.footFrame),
      thighR: scFrame(legRF.thighFrame), thighL: scFrame(legLF.thighFrame),
      kneeR: scFrame(legRF.kneeFrame), kneeL: scFrame(legLF.kneeFrame),
    },
  };
  return {
    landmarks, k, armAngle, torsoRel, headRel, shift,
    armR, armL, legR, legL, armRF, armLF, legRF, legLF,
    headFrame: headShifted,
  };
}

/** Skeleton joint positions and attachment frames for the Tideforge humanoid. */
export function humanoidLandmarks(opts: HumanoidLandmarkOptions = {}): HumanoidLandmarks {
  return solveHumanoid(opts).landmarks;
}

// ---------------------------------------------------------------------------
// SDF body pieces (local frames, canonical 1.8 m scale)
// ---------------------------------------------------------------------------

function smoothMany(base: Sdf, list: Array<[Sdf, number]>): Sdf {
  let out = base;
  for (const [fn, k] of list) out = sdfSmoothUnion(out, fn, k);
  return out;
}

function buildLowerBodySdf(): Sdf {
  let s: Sdf = sdEllipsoid([0, 0.975, 0], [0.166, 0.125, 0.112]); // pelvis
  const adds: Array<[Sdf, number]> = [
    [sdEllipsoid([0, 1.05, 0.0], [0.156, 0.105, 0.106]), 0.045], // lower belly
    [sdEllipsoid([0.074, 0.942, -0.062], [0.078, 0.09, 0.074]), 0.04], // glute R
    [sdEllipsoid([-0.074, 0.942, -0.062], [0.078, 0.09, 0.074]), 0.04], // glute L
    [sdEllipsoid([0, 0.93, 0.055], [0.1, 0.075, 0.065]), 0.04], // lower abdomen
  ];
  s = smoothMany(s, adds);
  return sdfSmoothIntersect(s, (x, y, z) => 0.84 - y, 0.0);
}

function buildUpperTorsoLocalSdf(): Sdf {
  // Canonical world coordinates (rotated as one rigid torso around the waist).
  let s: Sdf = sdEllipsoid([0, 1.145, 0.008], [0.144, 0.125, 0.102]); // abdomen
  const adds: Array<[Sdf, number]> = [
    [sdEllipsoid([0, 1.35, 0.004], [0.186, 0.17, 0.126]), 0.06], // ribcage
    [sdEllipsoid([0, 1.375, -0.058], [0.19, 0.145, 0.086]), 0.05], // upper back
    [sdEllipsoid([0.085, 1.382, 0.07], [0.088, 0.066, 0.058]), 0.032], // pec R
    [sdEllipsoid([-0.085, 1.382, 0.07], [0.088, 0.066, 0.058]), 0.032], // pec L
    [sdCapsule([0.17, 1.468, -0.01], [0.01, 1.535, -0.014], 0.05, 0.052), 0.04], // trap R
    [sdCapsule([-0.17, 1.468, -0.01], [-0.01, 1.535, -0.014], 0.05, 0.052), 0.04], // trap L
    [sdCapsule([0, 1.62, 0.0], [0, 1.49, -0.008], 0.05, 0.057), 0.028], // neck
    [sdEllipsoid([0, 1.5, -0.04], [0.1, 0.09, 0.08]), 0.04], // upper back / neck base
  ];
  s = smoothMany(s, adds);
  return sdfSmoothIntersect(s, (x, y, z) => 1.02 - y, 0.0);
}

function buildUpperArmSdf(): Sdf {
  // Local frame: origin at the shoulder joint, arm hanging along -Y, +Z forward.
  let s: Sdf = sdSphere([0, 0, 0], 0.063); // deltoid
  const adds: Array<[Sdf, number]> = [
    [sdCapsule([0, 0, 0], [0, -UPPER_ARM_LEN, 0], 0.055, 0.043), 0.03],
    [sdEllipsoid([0, -0.145, 0.014], [0.045, 0.09, 0.047]), 0.03], // biceps
    [sdEllipsoid([0, -0.155, -0.014], [0.043, 0.098, 0.046]), 0.03], // triceps
    [sdSphere([0, -UPPER_ARM_LEN, 0], 0.043), 0.022], // elbow
  ];
  s = smoothMany(s, adds);
  return sdfSmoothIntersect(s, (x, y, z) => -0.31 - y, 0.0);
}

function buildForearmSdf(): Sdf {
  // Local frame: origin at the elbow joint, forearm hanging along -Y.
  let s: Sdf = sdCapsule([0, 0, 0], [0, -FOREARM_LEN, 0], 0.043, 0.030);
  s = sdfSmoothUnion(s, sdEllipsoid([0, -0.08, 0.011], [0.043, 0.086, 0.042]), 0.028);
  return sdfSmoothIntersect(s, (x, y, z) => -0.28 - y, 0.0);
}

function buildThighSdf(): Sdf {
  // Local frame: origin at the hip joint, thigh along -Y.
  let s: Sdf = sdSphere([0, 0, 0], 0.088);
  const adds: Array<[Sdf, number]> = [
    [sdCapsule([0, 0, 0], [0, -THIGH_LEN, 0], 0.096, 0.06), 0.035],
    [sdEllipsoid([0, -0.195, 0.024], [0.078, 0.16, 0.079]), 0.04], // quad
    [sdEllipsoid([0, -0.2, -0.024], [0.071, 0.15, 0.071]), 0.04], // hamstring
    [sdSphere([0, -THIGH_LEN, 0], 0.061), 0.025], // knee
  ];
  s = smoothMany(s, adds);
  return sdfSmoothIntersect(s, (x, y, z) => -0.401 - y, 0.0);
}

function buildShinSdf(): Sdf {
  // Local frame: origin at the knee joint, shin along -Y, calf behind (-Z).
  let s: Sdf = sdCapsule([0, 0, 0], [0, -SHIN_LEN, 0], 0.058, 0.034);
  s = sdfSmoothUnion(s, sdEllipsoid([0, -0.155, -0.027], [0.057, 0.12, 0.063]), 0.035);
  return sdfSmoothIntersect(s, (x, y, z) => -0.409 - y, 0.0);
}

// ---------------------------------------------------------------------------
// SDF head sculpt + facial parts
// ---------------------------------------------------------------------------

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Eye globe centre/radius and spacing (canonical 1.8 m scale). */
const EYE_X = 0.0325;
const EYE_Y = 1.7;
const EYE_Z = 0.0735;
const EYE_R = 0.0130;

function buildHeadSdf(): Sdf {
  // Canonical 1.8 m scale; face toward +Z, head centre ~[0, 1.705, 0.006].
  let h: Sdf = sdEllipsoid([0, 1.728, -0.008], [0.072, 0.090, 0.093]); // cranium
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.752, 0.030], [0.058, 0.046, 0.054]), 0.03); // forehead
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.668, 0.020], [0.055, 0.057, 0.058]), 0.032); // mid-face mass
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.646, 0.050], [0.038, 0.034, 0.036]), 0.028); // maxilla / mouth bed
  for (const s of [-1, 1] as const) {
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.049, 1.694, 0.036], [0.019, 0.013, 0.028]), 0.022); // cheekbone
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.032, 1.686, 0.058], [0.024, 0.014, 0.024]), 0.014); // upper cheek
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.038, 1.654, 0.016], [0.012, 0.024, 0.024]), 0.022); // jaw side
    h = sdfSmoothUnion(h, sdCapsule([s * 0.010, 1.720, 0.084], [s * 0.050, 1.716, 0.073], 0.009, 0.0075), 0.014); // brow ridge
    h = sdfSmoothUnion(h, sdCapsule([s * 0.043, 1.634, 0.000], [s * 0.016, 1.609, 0.054], 0.011, 0.009), 0.022); // jawline
  }
  h = sdfSmoothUnion(h, sdSphere([0, 1.718, 0.084], 0.010), 0.012); // glabella
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.609, 0.065], [0.018, 0.014, 0.013]), 0.020); // chin
  // Ears: pinna shell, helix rim, lobe, tragus, carved concha and antihelix.
  for (const s of [-1, 1] as const) {
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.0745, 1.695, -0.004], [0.0085, 0.028, 0.018], [0, 0, s * 0.10]), 0.007);
    h = sdfSmoothUnion(h, sdCapsule([s * 0.079, 1.716, -0.010], [s * 0.0835, 1.680, -0.004], 0.0036, 0.0032), 0.005);
    h = sdfSmoothUnion(h, sdSphere([s * 0.0715, 1.6685, 0.002], 0.0068), 0.006);
    h = sdfSmoothUnion(h, sdSphere([s * 0.0695, 1.694, 0.010], 0.0042), 0.005);
    h = sdfSmoothSubtract(h, sdEllipsoid([s * 0.0785, 1.694, 0.0015], [0.0042, 0.0165, 0.0082]), 0.0022);
    h = sdfSmoothUnion(h, sdCapsule([s * 0.0765, 1.706, 0.001], [s * 0.0775, 1.686, 0.002], 0.0022), 0.003);
  }
  // Eye region: shallow orbital hollow, lid bulges, almond opening and upper crease.
  for (const s of [-1, 1] as const) {
    const ex = s * EYE_X;
    h = sdfSmoothSubtract(h, sdEllipsoid([ex, 1.701, 0.0870], [0.0195, 0.0125, 0.0080]), 0.006);
    h = sdfSmoothUnion(h, sdEllipsoid([ex, 1.7100, 0.0804], [0.0168, 0.0030, 0.0076]), 0.005);
    h = sdfSmoothUnion(h, sdEllipsoid([ex, 1.6904, 0.0804], [0.0156, 0.0018, 0.0068]), 0.005);
    h = sdfSmoothSubtract(h, sdEllipsoid([ex, 1.6998, 0.0882], [0.0150, 0.0066, 0.0110], [0, 0, s * 0.05]), 0.0012);
    h = sdfSmoothSubtract(h, sdCapsule([ex - s * 0.010, 1.7135, 0.0845], [ex + s * 0.012, 1.7105, 0.0800], 0.0011, 0.0010), 0.0015);
  }
  // Nose: bridge, tip, columella, alae, nostrils.
  h = sdfSmoothUnion(h, sdCapsule([0, 1.714, 0.080], [0, 1.689, 0.0900], 0.0042, 0.0052), 0.009);
  h = sdfSmoothUnion(h, sdSphere([0, 1.6810, 0.0940], 0.0064), 0.006);
  h = sdfSmoothUnion(h, sdCapsule([0, 1.678, 0.0935], [0, 1.666, 0.0890], 0.0040, 0.0036), 0.005);
  for (const s of [-1, 1] as const) {
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.0084, 1.6725, 0.0896], [0.0047, 0.0057, 0.0070]), 0.005);
    h = sdfSmoothSubtract(h, sdEllipsoid([s * 0.0054, 1.6654, 0.0928], [0.0022, 0.0014, 0.0032]), 0.0015);
  }
  // Philtrum groove (shallow).
  h = sdfSmoothSubtract(h, sdCapsule([0, 1.653, 0.0885], [0, 1.646, 0.0900], 0.0009, 0.0012), 0.0015);
  // Lips: cupid's bow upper lip, fuller lower lip.
  for (const s of [-1, 1] as const) {
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.0085, 1.6428, 0.0852], [0.0098, 0.0028, 0.0060], [0, s * 0.30, s * 0.06]), 0.0038);
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.0190, 1.6410, 0.0798], [0.0085, 0.0020, 0.0052], [0, s * 0.55, s * 0.08]), 0.0038);
    h = sdfSmoothUnion(h, sdEllipsoid([s * 0.0150, 1.6362, 0.0800], [0.0095, 0.0032, 0.0058], [0, s * 0.50, s * 0.10]), 0.0045);
  }
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.6428, 0.0870], [0.0062, 0.0030, 0.0058]), 0.0035);
  h = sdfSmoothUnion(h, sdEllipsoid([0, 1.6356, 0.0848], [0.0195, 0.0042, 0.0066]), 0.005);
  // Mouth crease.
  const crease: Vec3[] = [[0.0300, 1.6390, 0.0784], [0.019, 1.6392, 0.0826], [0.009, 1.6394, 0.0864], [0, 1.6396, 0.0884]];
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < crease.length - 1; i++) {
      const a = crease[i], b = crease[i + 1];
      const ra = 0.0012 + (0.0016 - 0.0012) * (i / (crease.length - 1));
      const rb = 0.0012 + (0.0016 - 0.0012) * ((i + 1) / (crease.length - 1));
      h = sdfSmoothSubtract(h, sdCapsule([s * a[0], a[1], a[2]], [s * b[0], b[1], b[2]], ra, rb), 0.0012);
    }
  }
  return h;
}

/** Hairline height for a given (x, z): forehead, temple recession, side and nape. */
function hairlineY(x: number, z: number): number {
  const ax = Math.abs(x);
  let y = 1.642;
  y += 0.044 * smoothstep(-0.10, -0.02, z); // nape up to above the ear
  y += 0.018 * smoothstep(-0.02, 0.025, z); // sideburn / temple
  y += 0.026 * smoothstep(0.025, 0.06, z); // temple to forehead
  y += 0.022 * smoothstep(0.06, 0.088, z); // forehead hairline
  y -= 0.008 * smoothstep(0.02, 0.06, ax) * (1 - smoothstep(0.07, 0.095, z)); // temple recession
  return y;
}

function buildHairSdf(): Sdf {
  let hair: Sdf = sdEllipsoid([0, 1.729, -0.002], [0.0785, 0.0925, 0.101]);
  hair = sdfSmoothIntersect(hair, (x, y, z) => hairlineY(x, z) - y, 0.004);
  for (const s of [-1, 1] as const) {
    hair = sdfSmoothSubtract(hair, sdEllipsoid([s * 0.079, 1.692, -0.003], [0.014, 0.031, 0.021]), 0.003);
    hair = sdfSmoothUnion(hair, sdCapsule([s * 0.077, 1.725, 0.010], [s * 0.072, 1.694, 0.017], 0.0052, 0.0036), 0.003);
  }
  return hair;
}

/** Raised paint-layer shell on the skin: keeps a thin band above the surface where `mask` is inside. */
function surfacePatchSdf(head: Sdf, mask: Sdf, lift: number, base: number): Sdf {
  return (x, y, z) => {
    const d = head(x, y, z);
    return Math.max(d - lift, -d - base, mask(x, y, z));
  };
}

function browMaskSdf(): Sdf {
  let m: Sdf = sdCapsule([0.010, 1.7225, 0.0950], [0.024, 1.7255, 0.0895], 0.0026, 0.0034);
  m = sdfSmoothUnion(m, sdCapsule([0.024, 1.7255, 0.0895], [0.039, 1.7235, 0.0832], 0.0034, 0.0028), 0.002);
  m = sdfSmoothUnion(m, sdCapsule([0.039, 1.7235, 0.0832], [0.053, 1.7175, 0.0770], 0.0028, 0.0013), 0.002);
  return m;
}

function buildBrowsSdf(head: Sdf): Sdf {
  const mask = browMaskSdf();
  const mirrored: Sdf = (x, y, z) => mask(-x, y, z);
  return surfacePatchSdf(head, (x, y, z) => Math.min(mask(x, y, z), mirrored(x, y, z)), 0.0022, 0.0002);
}

function beardMaskSdf(): Sdf {
  let m: Sdf = sdEllipsoid([0, 1.612, 0.050], [0.050, 0.034, 0.048]);
  m = sdfSmoothUnion(m, sdEllipsoid([0, 1.590, 0.026], [0.040, 0.022, 0.048]), 0.02);
  for (const s of [-1, 1] as const) {
    m = sdfSmoothUnion(m, sdCapsule([s * 0.030, 1.648, 0.076], [s * 0.046, 1.624, 0.050], 0.012, 0.015), 0.02);
    m = sdfSmoothUnion(m, sdCapsule([s * 0.004, 1.650, 0.089], [s * 0.021, 1.647, 0.084], 0.006, 0.0045), 0.006);
    m = sdfSmoothUnion(m, sdCapsule([s * 0.0715, 1.701, 0.010], [s * 0.067, 1.676, 0.024], 0.0075, 0.0055), 0.01);
  }
  // Keep lips and the area under the lower lip clean.
  m = sdfSmoothSubtract(m, sdEllipsoid([0, 1.6385, 0.094], [0.0245, 0.0075, 0.02]), 0.004);
  return m;
}

function buildBeardSdf(head: Sdf): Sdf {
  return surfacePatchSdf(head, beardMaskSdf(), 0.0018, 0.0002);
}

// ---------------------------------------------------------------------------
// Hands and feet
// ---------------------------------------------------------------------------

/** Right hand SDF in wrist-local space (wrist at origin, fingers toward -Y, thumb +Z). */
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
  f = sdfSmoothIntersect(f, (x, y, z) => 0.002 - y, 0.008);
  return f;
}

/** Reflect a right-side local part across X into its left-side twin (normals + winding flipped). */
function reflectGeometryX(g: Geometry): Geometry {
  const uv = ensureGeometryUv(g);
  const P = new Float32Array(g.positions.length);
  const N = new Float32Array(g.normals.length);
  for (let i = 0; i < P.length; i += 3) {
    P[i] = -g.positions[i]; P[i + 1] = g.positions[i + 1]; P[i + 2] = g.positions[i + 2];
    N[i] = -g.normals[i]; N[i + 1] = g.normals[i + 1]; N[i + 2] = g.normals[i + 2];
  }
  const I = new Uint32Array(g.indices);
  for (let t = 0; t < I.length; t += 3) {
    const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp;
  }
  return buildGeometry({ positions: P, normals: N, indices: I, uv }, true);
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
  /** Hair sampling resolution along its longest axis (default ~55% of headResolution). */
  hairResolution?: number;
  /** Also sculpt a short beard / stubble shell (default false). */
  beard?: boolean;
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
  /** Sclera (eye whites), posed. */
  eyes: Geometry;
  /** Iris discs, posed. */
  irises: Geometry;
  /** Pupil discs, posed. */
  pupils: Geometry;
  /** Eyebrows (raised surface layer on the head), posed. */
  brows: Geometry;
  /** Short hair cap, posed. */
  hair: Geometry;
  /** Short beard / stubble shell when opts.beard is true. */
  beard?: Geometry;
}

/**
 * Sculpt a complete humanoid mannequin from blended SDF primitives, optionally
 * posed with FK legs/torso/head and FK or analytic-IK arms. Returns named
 * world-space geometries + landmarks/frames used to place garments and gear.
 */
export function humanoidBase(opts: HumanoidOptions = {}): HumanoidBase {
  const solved = solveHumanoid(opts);
  const lm = solved.landmarks;
  const k = solved.k;
  const bodyRes = opts.resolution ?? 104;
  const headRes = opts.headResolution ?? 42;
  const handRes = opts.handResolution ?? 28;
  const footRes = opts.footResolution ?? 30;
  const hairRes = opts.hairResolution ?? Math.max(22, Math.min(80, Math.round(headRes * 0.55)));
  for (const [label, v] of [["resolution", bodyRes], ["headResolution", headRes], ["handResolution", handRes], ["footResolution", footRes], ["hairResolution", hairRes]] as const) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 8 || v > 220) {
      throw new Error(`humanoidBase: ${label} must be a finite number between 8 and 220`);
    }
  }
  const shift = solved.shift;
  const addShift = (f: PoseFrame): { pos: Vec3; quat: Quat } => ({ pos: add(f.pos, shift), quat: f.quat });
  const ID_FRAME: PoseFrame = { pos: [0, 0, 0], quat: IDENTITY_Q };

  // --- Body SDF: lower body + rotated upper torso + posed limbs --------------
  const lowerSdf = buildLowerBodySdf();
  const upperSdf = buildUpperTorsoLocalSdf();
  const upperArmSdf = buildUpperArmSdf();
  const foreArmSdf = buildForearmSdf();
  const thighSdf = buildThighSdf();
  const shinSdf = buildShinSdf();

  let bodySdf: Sdf = sdfTransform(lowerSdf, { pos: shift, quat: IDENTITY_Q });
  bodySdf = sdfSmoothUnion(bodySdf, sdfTransform(upperSdf, addShift(solved.torsoRel)), 0.035);
  const arms = [[solved.armR, solved.armRF], [solved.armL, solved.armLF]] as const;
  for (const [unshifted, shifted] of arms) {
    bodySdf = sdfSmoothUnion(bodySdf, sdfTransform(upperArmSdf, { pos: shifted.shoulder, quat: unshifted.upperQ }), 0.032);
    bodySdf = sdfSmoothUnion(bodySdf, sdfTransform(foreArmSdf, { pos: shifted.elbow, quat: unshifted.foreQ }), 0.026);
  }
  const legs = [[solved.legR, solved.legRF], [solved.legL, solved.legLF]] as const;
  for (const [unshifted, shifted] of legs) {
    bodySdf = sdfSmoothUnion(bodySdf, sdfTransform(thighSdf, { pos: shifted.hip, quat: unshifted.thighQ }), 0.036);
    bodySdf = sdfSmoothUnion(bodySdf, sdfTransform(shinSdf, { pos: shifted.knee, quat: unshifted.shinQ }), 0.026);
  }

  // Sampling volume from posed joints/torso boxes.
  const mn: Vec3 = [Infinity, Infinity, Infinity];
  const mx: Vec3 = [-Infinity, -Infinity, -Infinity];
  const include = (p: Vec3, r: number): void => {
    for (let a = 0; a < 3; a++) {
      if (p[a] - r < mn[a]) mn[a] = p[a] - r;
      if (p[a] + r > mx[a]) mx[a] = p[a] + r;
    }
  };
  const torsoShifted = addShift(solved.torsoRel);
  for (const x of [-0.23, 0.23]) for (const y of [0.84, 1.2]) for (const z of [-0.2, 0.2]) include(add([x, y, z], shift), 0.03);
  for (const x of [-0.25, 0.25]) for (const y of [1.02, 1.68]) for (const z of [-0.22, 0.23]) include(applyPoseFrame(torsoShifted, [x, y, z]), 0.03);
  for (const [, shifted] of arms) {
    include(shifted.shoulder, 0.1); include(shifted.elbow, 0.075); include(shifted.wrist, 0.06);
  }
  for (const [, shifted] of legs) {
    include(shifted.hip, 0.11); include(shifted.knee, 0.085); include(shifted.ankle, 0.08);
  }
  let body = sdfMesh(bodySdf, { min: mn, max: mx, resolution: bodyRes });

  // --- Head, face parts -------------------------------------------------------
  const headSdf = buildHeadSdf();
  const headCanonical = sdfMesh(headSdf, { min: [-0.093, 1.574, -0.108], max: [0.093, 1.832, 0.114], resolution: headRes });
  const hairCanonical = sdfMesh(buildHairSdf(), { min: [-0.088, 1.634, -0.112], max: [0.088, 1.834, 0.104], resolution: hairRes });
  const browsCanonical = sdfMesh(buildBrowsSdf(headSdf), { min: [-0.06, 1.708, 0.064], max: [0.06, 1.734, 0.104], resolution: [60, 16, 22] });
  const eyeFront = EYE_Z + EYE_R;
  const eyeSpheres: Geometry[] = [];
  const irisDiscs: Geometry[] = [];
  const pupilDiscs: Geometry[] = [];
  for (const s of [-1, 1]) {
    eyeSpheres.push(transformGeometry(sphere({ radius: EYE_R, widthSegments: 22, heightSegments: 14 }), { pos: [s * EYE_X, EYE_Y, EYE_Z] }));
    irisDiscs.push(transformGeometry(sphere({ radius: 0.0076, widthSegments: 18, heightSegments: 12 }), { pos: [s * EYE_X, EYE_Y, eyeFront - 0.0005], scale: [1, 1, 0.18] }));
    pupilDiscs.push(transformGeometry(sphere({ radius: 0.0030, widthSegments: 14, heightSegments: 10 }), { pos: [s * EYE_X, EYE_Y, eyeFront + 0.0002], scale: [1, 1, 0.3] }));
  }
  const eyesCanonical = mergeGeometries(eyeSpheres);
  const irisesCanonical = mergeGeometries(irisDiscs);
  const pupilsCanonical = mergeGeometries(pupilDiscs);
  const beardCanonical = opts.beard === true
    ? sdfMesh(buildBeardSdf(headSdf), { min: [-0.085, 1.574, -0.06], max: [0.085, 1.729, 0.112], resolution: Math.max(24, Math.round(headRes * 0.5)) })
    : undefined;
  const headXf = { pos: solved.headFrame.pos, quat: solved.headFrame.quat };
  let head = transformGeometry(headCanonical, headXf);
  let hair = transformGeometry(hairCanonical, headXf);
  let brows = transformGeometry(browsCanonical, headXf);
  let eyes = transformGeometry(eyesCanonical, headXf);
  let irises = transformGeometry(irisesCanonical, headXf);
  let pupils = transformGeometry(pupilsCanonical, headXf);
  let beard = beardCanonical ? transformGeometry(beardCanonical, headXf) : undefined;

  // --- Hands / feet -------------------------------------------------------------
  const handLocal = sdfMesh(buildHandSdf(), { min: [-0.065, -0.215, -0.07], max: [0.045, 0.06, 0.09], resolution: handRes });
  const handR = transformGeometry(handLocal, solved.armRF.handFrame);
  const handL = transformGeometry(reflectGeometryX(handLocal), solved.armLF.handFrame);
  let hands = mergeGeometries([handR, handL]);

  const footLocal = sdfMesh(buildFootSdf(), { min: [-0.075, -0.012, -0.1], max: [0.075, 0.16, 0.22], resolution: footRes });
  const footR = transformGeometry(footLocal, solved.legRF.footFrame);
  const footL = transformGeometry(footLocal, solved.legLF.footFrame);
  let feet = mergeGeometries([footR, footL]);

  if (Math.abs(k - 1) > 1e-9) {
    const s = { scale: k };
    body = transformGeometry(body, s);
    head = transformGeometry(head, s);
    hair = transformGeometry(hair, s);
    brows = transformGeometry(brows, s);
    eyes = transformGeometry(eyes, s);
    irises = transformGeometry(irises, s);
    pupils = transformGeometry(pupils, s);
    if (beard) beard = transformGeometry(beard, s);
    hands = transformGeometry(hands, s);
    feet = transformGeometry(feet, s);
  }
  return { landmarks: lm, head, body, hands, feet, eyes, irises, pupils, brows, hair, beard };
}

// ---------------------------------------------------------------------------
// Body-region masks for garments on posed characters
// ---------------------------------------------------------------------------

function segDist(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < 1e-12) return length(sub(p, a));
  let t = dot(sub(p, a), ab) / l2;
  t = Math.max(0, Math.min(1, t));
  const q = add(a, scale(ab, t));
  return length(sub(p, q));
}

export interface BodyRegionOptions {
  /** Include torso (waist to neck). */
  torso?: boolean;
  /** Metres of torso below the waist to include (jacket hem; default 0.09). */
  torsoHem?: number;
  /** Include sleeves from shoulders to `sleeveEnd` fraction along the forearm (default 0.9). */
  sleeves?: number | false;
  /** Include trousers around the pelvis + legs down to `legEnd` along the shin (default 0.95). */
  legs?: number | false;
  /** Exclusion radius around the head centre (default 0.155). */
  excludeHead?: number;
}

/**
 * Predicate for garmentShell.keep that follows the posed skeleton: torso,
 * sleeve and trouser regions based on landmarks/joint capsules. Points near
 * the head are excluded so collars/necks stay clean.
 */
export function bodyRegionMask(lm: HumanoidLandmarks, opts: BodyRegionOptions = {}): (p: Vec3) => boolean {
  const excludeHead = opts.excludeHead ?? 0.155;
  const torso = opts.torso ?? true;
  const torsoHem = opts.torsoHem ?? 0.09;
  const sleeves = opts.sleeves ?? 0.9;
  const legs = opts.legs ?? 0.95;
  const torsoDown = normalize(sub(lm.waist, lm.chest));
  const hemPoint = add(lm.waist, scale(torsoDown, torsoHem));
  const torsoTop = lm.neckBase;
  const armChains = [
    [lm.shoulderR, lm.elbowR, lm.wristR] as const,
    [lm.shoulderL, lm.elbowL, lm.wristL] as const,
  ];
  const legChains = [
    [lm.hipR, lm.kneeR, lm.ankleR] as const,
    [lm.hipL, lm.kneeL, lm.ankleL] as const,
  ];
  const pelvisCenter = add(lm.pelvis, [0, 0.005, 0]);
  return (p: Vec3): boolean => {
    if (length(sub(p, lm.head)) < excludeHead) return false;
    if (torso && segDist(p, hemPoint, torsoTop) < 0.238) return true;
    if (sleeves !== false) {
      for (const [s, e, w] of armChains) {
        const foreEnd = add(e, scale(sub(w, e), sleeves));
        if (segDist(p, s, e) < 0.118 || segDist(p, e, foreEnd) < 0.118) return true;
      }
    }
    if (legs !== false) {
      for (const [h, k, a] of legChains) {
        const shinEnd = add(k, scale(sub(a, k), legs));
        if (segDist(p, h, k) < 0.165 || segDist(p, k, shinEnd) < 0.165) return true;
      }
      // Waistband / pelvis cap around the hip ellipse.
      const dx = (p[0] - pelvisCenter[0]) / 0.208;
      const dy = (p[1] - pelvisCenter[1]) / 0.075;
      const dz = (p[2] - pelvisCenter[2]) / 0.166;
      if (dx * dx + dy * dy + dz * dz <= 1) return true;
    }
    return false;
  };
}

// ---------------------------------------------------------------------------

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
