// Phase 4: humanoid rig preset, keyframe animation clips, pose sampling and
// seeded character variations on top of the FK/IK pose solver.
import {
  type AnimationSpec,
  type AnimationTrack,
  type BoneSpec,
  type RigSpec,
  type Vec3,
  add,
  clamp,
  lerp,
  mix,
  TAU,
} from "./core.ts";
import type { HumanoidLandmarks, HumanoidPose, HandTarget } from "./character.ts";

export interface HumanoidRigOptions {
  /** Include the root bone at the world origin (default true). */
  root?: boolean;
  /** Include arm chains (default true). */
  arms?: boolean;
  /** Include leg chains (default true). */
  legs?: boolean;
}

/**
 * Build a standard 18-bone humanoid rig from landmarks (rest pose = landmarks,
 * so it works for the default A-pose and for any solved dynamic pose).
 * Bones: root, pelvis, spine, chest, neck, head, upperArm/forearm/hand R+L,
 * thigh/shin/foot R+L. Pairs with `skin: true` automatic weights.
 */
export function humanoidRig(lm: HumanoidLandmarks, opts: HumanoidRigOptions = {}): RigSpec {
  if (!lm || typeof lm !== "object" || !Array.isArray(lm.pelvis) || !Array.isArray(lm.chest) || !Array.isArray(lm.head)) {
    throw new Error("humanoidRig: expected landmarks from humanoidLandmarks()");
  }
  const bones: BoneSpec[] = [];
  const push = (name: string, pos: Vec3, parent?: string): void => {
    bones.push({ name, pos: [pos[0], pos[1], pos[2]], ...(parent ? { parent } : {}) });
  };
  const withRoot = opts.root !== false;
  const withArms = opts.arms !== false;
  const withLegs = opts.legs !== false;
  const pelvisParent = withRoot ? "root" : undefined;
  if (withRoot) push("root", [0, 0, 0]);
  push("pelvis", lm.pelvis, pelvisParent);
  push("spine", mix(lm.pelvis, lm.chest, 0.5), "pelvis");
  push("chest", lm.chest, "spine");
  push("neck", lm.neckBase ?? mix(lm.chest, lm.head, 0.6), "chest");
  push("head", lm.head, "neck");
  if (withArms) {
    for (const side of ["R", "L"] as const) {
      const shoulder = side === "R" ? lm.shoulderR : lm.shoulderL;
      const elbow = side === "R" ? lm.elbowR : lm.elbowL;
      const wrist = side === "R" ? lm.wristR : lm.wristL;
      push(`upperArm${side}`, shoulder, "chest");
      push(`forearm${side}`, elbow, `upperArm${side}`);
      push(`hand${side}`, wrist, `forearm${side}`);
    }
  }
  if (withLegs) {
    for (const side of ["R", "L"] as const) {
      const hip = side === "R" ? lm.hipR : lm.hipL;
      const knee = side === "R" ? lm.kneeR : lm.kneeL;
      const ankle = side === "R" ? lm.ankleR : lm.ankleL;
      push(`thigh${side}`, hip, "pelvis");
      push(`shin${side}`, knee, `thigh${side}`);
      push(`foot${side}`, ankle, `shin${side}`);
    }
  }
  return { bones };
}

// ---------------------------------------------------------------------------
// Built-in animation clips
// ---------------------------------------------------------------------------

export type HumanoidClipKind = "idle" | "aim" | "walk";

export interface HumanoidClipOptions {
  /** Clip duration in seconds (default depends on kind: idle 2.4, aim 1.8, walk 1.0). */
  duration?: number;
  /** Motion amplitude multiplier (default 1). */
  amplitude?: number;
}

function periodicTrack(bone: string, duration: number, amp: Vec3, cycles: number, phase: number, samples = 8): AnimationTrack {
  const keys: AnimationTrack["keys"] = [];
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const s = Math.sin(TAU * cycles * u + phase);
    keys.push({ t: Math.round(u * duration * 1e6) / 1e6, rot: [amp[0] * s, amp[1] * s, amp[2] * s] });
  }
  return { bone, path: "rotation", keys };
}

/**
 * Ready-made looping humanoid clips. Rotation keys are additive Euler deltas
 * relative to the rig's rest pose, so they layer onto any posed skeleton.
 */
export function humanoidClip(kind: HumanoidClipKind, opts: HumanoidClipOptions = {}): AnimationSpec {
  if (kind !== "idle" && kind !== "aim" && kind !== "walk") {
    throw new Error('humanoidClip: kind must be "idle", "aim" or "walk"');
  }
  const amplitude = opts.amplitude ?? 1;
  if (typeof amplitude !== "number" || !Number.isFinite(amplitude) || amplitude < 0) {
    throw new Error("humanoidClip: amplitude must be a non-negative finite number");
  }
  const defDur = kind === "idle" ? 2.4 : kind === "aim" ? 1.8 : 1.0;
  const duration = opts.duration ?? defDur;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
    throw new Error("humanoidClip: duration must be a positive finite number of seconds");
  }
  const a = amplitude;
  let tracks: AnimationTrack[];
  if (kind === "idle") {
    tracks = [
      periodicTrack("spine", duration, [0.012 * a, 0.01 * a, 0], 1, 0.2),
      periodicTrack("chest", duration, [0.022 * a, 0.012 * a, 0], 1, 0.6),
      periodicTrack("head", duration, [0.01 * a, 0.04 * a, 0.008 * a], 1, 1.2),
      periodicTrack("upperArmR", duration, [0.03 * a, 0, 0.02 * a], 1, 0.4),
      periodicTrack("upperArmL", duration, [0.03 * a, 0, 0.02 * a], 1, 2.0),
      periodicTrack("forearmR", duration, [0.02 * a, 0, 0], 1, 0.9),
      periodicTrack("forearmL", duration, [0.02 * a, 0, 0], 1, 2.5),
    ];
  } else if (kind === "aim") {
    tracks = [
      periodicTrack("spine", duration, [0.012 * a, 0.015 * a, 0], 1, 0.1),
      periodicTrack("chest", duration, [0.02 * a, 0.025 * a, 0], 1, 0.3),
      periodicTrack("head", duration, [0.008 * a, 0.03 * a, 0], 1, 1.4),
      periodicTrack("upperArmR", duration, [0.03 * a, 0.012 * a, 0], 1, 0.2),
      periodicTrack("forearmR", duration, [0.02 * a, 0, 0], 1, 0.5),
      periodicTrack("upperArmL", duration, [0.032 * a, 0, 0], 1, 0.8),
      periodicTrack("forearmL", duration, [0.02 * a, 0, 0], 1, 1.1),
      periodicTrack("thighR", duration, [0.012 * a, 0, 0], 1, 0.3),
      periodicTrack("thighL", duration, [0.012 * a, 0, 0], 1, 0.9),
    ];
  } else {
    tracks = [
      periodicTrack("thighR", duration, [0.34 * a, 0, 0], 1, 0),
      periodicTrack("shinR", duration, [0.24 * a, 0, 0], 1, 1.9),
      periodicTrack("thighL", duration, [0.34 * a, 0, 0], 1, Math.PI),
      periodicTrack("shinL", duration, [0.24 * a, 0, 0], 1, 1.9 + Math.PI),
      periodicTrack("upperArmR", duration, [0.24 * a, 0, 0], 1, Math.PI),
      periodicTrack("upperArmL", duration, [0.24 * a, 0, 0], 1, 0),
      periodicTrack("forearmR", duration, [0.16 * a, 0, 0], 1, 0.7),
      periodicTrack("forearmL", duration, [0.16 * a, 0, 0], 1, 0.7 + Math.PI),
      periodicTrack("chest", duration, [0.02 * a, 0.06 * a, 0], 1, Math.PI / 2),
      periodicTrack("spine", duration, [0.02 * a, 0.03 * a, 0], 1, 0),
    ];
    // Vertical pelvis bob (two bounces per stride).
    const bobKeys: AnimationTrack["keys"] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      bobKeys.push({ t: Math.round(u * duration * 1e6) / 1e6, pos: [0, -0.018 * a * Math.abs(Math.sin(TAU * u)), 0] });
    }
    tracks.push({ bone: "pelvis", path: "translation", keys: bobKeys });
  }
  return { name: kind, duration, loop: true, tracks };
}

/** Sample an AnimationSpec at `time` seconds → additive Euler pose deltas per bone. */
export function sampleClip(clip: AnimationSpec, time: number): Record<string, Vec3> {
  if (!clip || typeof clip !== "object" || !Array.isArray(clip.tracks)) throw new Error("sampleClip: expected an AnimationSpec");
  if (typeof time !== "number" || !Number.isFinite(time)) throw new Error("sampleClip: time must be a finite number");
  const t = clamp(time, 0, clip.duration);
  const out: Record<string, Vec3> = {};
  for (const track of clip.tracks) {
    if ((track.path ?? "rotation") !== "rotation") continue;
    const keys = track.keys;
    if (!Array.isArray(keys) || keys.length === 0) continue;
    let rot: Vec3 = [0, 0, 0];
    if (t <= keys[0].t) {
      const r = keys[0].rot ?? [0, 0, 0];
      rot = [r[0], r[1], r[2]];
    } else if (t >= keys[keys.length - 1].t) {
      const r = keys[keys.length - 1].rot ?? [0, 0, 0];
      rot = [r[0], r[1], r[2]];
    } else {
      for (let i = 0; i < keys.length - 1; i++) {
        const a = keys[i], b = keys[i + 1];
        if (t < a.t || t > b.t) continue;
        const span = b.t - a.t;
        const f = span > 1e-9 ? (t - a.t) / span : 1;
        const ra = a.rot ?? [0, 0, 0], rb = b.rot ?? [0, 0, 0];
        rot = [lerp(ra[0], rb[0], f), lerp(ra[1], rb[1], f), lerp(ra[2], rb[2], f)];
        break;
      }
    }
    const existing = out[track.bone];
    out[track.bone] = existing ? [existing[0] + rot[0], existing[1] + rot[1], existing[2] + rot[2]] : rot;
  }
  return out;
}

/** Rig bone name → HumanoidPose field used by the solver (for preview poses). */
const BONE_POSE_FIELDS: Record<string, keyof HumanoidPose> = {
  spine: "torso", chest: "torso",
  neck: "head", head: "head",
  upperArmR: "shoulderR", forearmR: "elbowR", handR: "wristR",
  upperArmL: "shoulderL", forearmL: "elbowL", handL: "wristL",
  thighR: "hipR", shinR: "kneeR", footR: "ankleR",
  thighL: "hipL", shinL: "kneeL", footL: "ankleL",
};

/**
 * Sample a clip into HumanoidPose-field deltas (bone names mapped to solver
 * fields: upperArmR→shoulderR, thighR→hipR, spine/chest→torso, …). Feed the
 * result to humanoidLandmarks({ pose: { ...basePose, ...deltas } }) to pose
 * the character kit. Translation tracks (pelvis bob) are ignored here.
 */
export function samplePoseClip(clip: AnimationSpec, time: number): HumanoidPose {
  const perBone = sampleClip(clip, time);
  const out: HumanoidPose = {};
  for (const [bone, rot] of Object.entries(perBone)) {
    const field = BONE_POSE_FIELDS[bone];
    if (!field) continue;
    const cur = (out as Record<string, Vec3 | undefined>)[field] ?? [0, 0, 0];
    (out as Record<string, Vec3>)[field] = [cur[0] + rot[0], cur[1] + rot[1], cur[2] + rot[2]];
  }
  return out;
}

/** Copy a rig and set its preview pose to the sampled clip at `time` (HumanoidPose field names). */
export function applyClipPose(rig: RigSpec, clip: AnimationSpec, time: number): RigSpec {
  return { ...rig, pose: { ...(rig.pose ?? {}), ...samplePoseClip(clip, time) } };
}

// ---------------------------------------------------------------------------
// Seeded variations
// ---------------------------------------------------------------------------

/** Deterministic mulberry32 PRNG in 0..1. */
export function seededRandom(seed: number): () => number {
  if (typeof seed !== "number" || !Number.isFinite(seed)) throw new Error("seededRandom: seed must be a finite number");
  let s = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  return (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface HumanoidVariationOptions {
  /** Stance to vary (default A-pose). */
  base?: HumanoidPose;
  /** Jitter strength 0..1 (default 0.35). */
  amplitude?: number;
  /** Height multiplier range (default [0.94, 1.06] around the 1.8 m baseline). */
  heightRange?: [number, number];
}

export interface HumanoidVariation {
  name: string;
  seed: number;
  /** Body height in metres for humanoidLandmarks({ height }). */
  height: number;
  pose: HumanoidPose;
  /** Suggested sRGB palette picks for this variant. */
  palette: { skin: string; cloth: string; gear: string };
}

const SKIN_TONES = ["#a97e60", "#8d5a3c", "#6b4630", "#c29473", "#e0b28c"];
const CLOTH_TONES = ["#4c5840", "#5c5648", "#3f4a52", "#5a4a3a", "#38402f"];
const GEAR_TONES = ["#1e2226", "#2a2a2a", "#33302a", "#20262a"];

/**
 * Deterministic character variant: stature, jittered dynamic stance and a
 * matching skin/cloth/gear colour pick, driven only by a numeric seed.
 */
export function humanoidVariation(seed: number, opts: HumanoidVariationOptions = {}): HumanoidVariation {
  const rnd = seededRandom(seed);
  const amplitude = opts.amplitude ?? 0.35;
  if (typeof amplitude !== "number" || !Number.isFinite(amplitude) || amplitude < 0 || amplitude > 1) {
    throw new Error("humanoidVariation: amplitude must be between 0 and 1");
  }
  const hr = opts.heightRange ?? [0.94, 1.06];
  if (!Array.isArray(hr) || hr.length !== 2 || hr.some((v) => typeof v !== "number" || !Number.isFinite(v) || v <= 0) || hr[1] < hr[0]) {
    throw new Error("humanoidVariation: heightRange must be [min, max] with 0 < min <= max");
  }
  const jr = (base: Vec3 | undefined, amount: number, idx: number): Vec3 => {
    const b = base ?? [0, 0, 0];
    // Avoid re-drawing symmetry for left/right at the same seed index ordering while staying deterministic.
    void idx;
    return [b[0] + (rnd() * 2 - 1) * amount, b[1] + (rnd() * 2 - 1) * amount, b[2] + (rnd() * 2 - 1) * amount];
  };
  const base = opts.base ?? {};
  const rotJit = 0.11 * amplitude;
  const limbJit = 0.06 * amplitude;
  const pose: HumanoidPose = {
    torso: jr(base.torso, rotJit, 0),
    head: jr(base.head, rotJit * 0.6, 1),
    hipL: jr(base.hipL, limbJit, 2),
    hipR: jr(base.hipR, limbJit, 3),
    kneeL: jr(base.kneeL, limbJit, 4),
    kneeR: jr(base.kneeR, limbJit, 5),
    ankleL: jr(base.ankleL, limbJit, 6),
    ankleR: jr(base.ankleR, limbJit, 7),
  };
  const hand = (h: HandTarget | undefined, idx: number): HandTarget | undefined => {
    if (!h) return undefined;
    return {
      wrist: jr(h.wrist, 0.05 * amplitude, idx),
      ...(h.pole ? { pole: jr(h.pole, 0.05 * amplitude, idx + 1) } : {}),
      ...(h.wristEuler ? { wristEuler: h.wristEuler } : {}),
    };
  };
  const handR = hand(base.handR, 8);
  const handL = hand(base.handL, 10);
  if (handR) pose.handR = handR;
  if (handL) pose.handL = handL;
  if (base.shoulderR) pose.shoulderR = jr(base.shoulderR, limbJit * 0.5, 12);
  if (base.shoulderL) pose.shoulderL = jr(base.shoulderL, limbJit * 0.5, 13);
  if (base.elbowR) pose.elbowR = jr(base.elbowR, limbJit * 0.5, 14);
  if (base.elbowL) pose.elbowL = jr(base.elbowL, limbJit * 0.5, 15);
  if (base.wristR) pose.wristR = jr(base.wristR, limbJit * 0.5, 16);
  if (base.wristL) pose.wristL = jr(base.wristL, limbJit * 0.5, 17);
  if (base.root) pose.root = jr(base.root, 0.01, 18);
  // Any remaining explicit pose fields pass through unchanged.
  for (const k of ["shoulderR", "shoulderL", "elbowR", "elbowL", "wristR", "wristL"] as const) {
    void k;
  }
  const pick = <T,>(arr: T[]): T => arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
  return {
    name: `variant_${Math.abs(Math.floor(seed))}`,
    seed,
    height: 1.8 * lerp(hr[0], hr[1], rnd()),
    pose,
    palette: { skin: pick(SKIN_TONES), cloth: pick(CLOTH_TONES), gear: pick(GEAR_TONES) },
  };
}
