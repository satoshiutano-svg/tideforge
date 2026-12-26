// Tiny dependency-free math helpers. Vectors are plain [x, y, z] tuples;
// matrices are 16-number arrays in glTF's column-major order.

export type Vec3 = [number, number, number];
export type Mat4 = number[];

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return [x, y, z];
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function length(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vec3Dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (l < 1e-12) return [0, 1, 0];
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function mat4Identity(): Mat4 {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export function mat4Multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[row] * b[col * 4] +
        a[4 + row] * b[col * 4 + 1] +
        a[8 + row] * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

export type Quat = [number, number, number, number];

export function normalizeQuat(q: Quat): Quat {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  if (l < 1e-12) return [0, 0, 0, 1];
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** Hamilton product a * b: the rotation b is applied first, then a. */
export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** Quaternion for Euler XYZ (radians), matching rotationEulerXYZ: R = Rx * Ry * Rz. */
export function quatFromEulerXYZ(rot: Vec3): Quat {
  const [x, y, z] = rot;
  const qx: Quat = [Math.sin(x / 2), 0, 0, Math.cos(x / 2)];
  const qy: Quat = [0, Math.sin(y / 2), 0, Math.cos(y / 2)];
  const qz: Quat = [0, 0, Math.sin(z / 2), Math.cos(z / 2)];
  return normalizeQuat(quatMultiply(quatMultiply(qx, qy), qz));
}

/** Euler XYZ (radians) from a unit quaternion, inverse of quatFromEulerXYZ. */
export function quatToEulerXYZ(q: Quat): Vec3 {
  const [x, y, z, w] = normalizeQuat(q);
  const sinY = Math.max(-1, Math.min(1, 2 * (x * z + w * y)));
  const ey = Math.asin(sinY);
  if (Math.abs(sinY) > 0.999999) {
    return [Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + z * z)), ey, 0];
  }
  const ex = Math.atan2(2 * (w * x - y * z), 1 - 2 * (x * x + y * y));
  const ez = Math.atan2(2 * (w * z - x * y), 1 - 2 * (y * y + z * z));
  return [cleanZeroNum(ex), cleanZeroNum(ey), cleanZeroNum(ez)];
}

function cleanZeroNum(v: number): number {
  return v === 0 ? 0 : v;
}

/** Quaternion rotating unit vector `from` onto unit vector `to`. */
export function quatFromTo(from: Vec3, to: Vec3): Quat {
  const a = normalize(from);
  const b = normalize(to);
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    let axis = cross(a, [1, 0, 0]);
    if (length(axis) < 1e-6) axis = cross(a, [0, 1, 0]);
    const n = normalize(axis);
    return [n[0], n[1], n[2], 0];
  }
  const c = cross(a, b);
  return normalizeQuat([c[0], c[1], c[2], 1 + d]);
}

/**
 * Quaternion for a camera at `eye` looking at `target` (Y-up).
 * glTF and Tideforge cameras look down local -Z with local +Y up.
 */
export function quatLookAt(eye: Vec3, target: Vec3, up: Vec3 = [0, 1, 0]): Quat {
  const f = normalize(sub(target, eye));
  let r = cross(f, up);
  if (length(r) < 1e-6) r = cross(f, [0, 0, 1]);
  if (length(r) < 1e-6) r = [1, 0, 0];
  r = normalize(r);
  const u = normalize(cross(r, f));
  const z = scale(f, -1);
  // Rotation matrix columns: right, up, back (= -forward).
  const m00 = r[0], m10 = r[1], m20 = r[2];
  const m01 = u[0], m11 = u[1], m21 = u[2];
  const m02 = z[0], m12 = z[1], m22 = z[2];
  const trace = m00 + m11 + m22;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    qw = 0.25 * s;
    qx = (m21 - m12) / s;
    qy = (m02 - m20) / s;
    qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    qw = (m21 - m12) / s;
    qx = 0.25 * s;
    qy = (m01 + m10) / s;
    qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    qw = (m02 - m20) / s;
    qx = (m01 + m10) / s;
    qy = 0.25 * s;
    qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    qw = (m10 - m01) / s;
    qx = (m02 + m20) / s;
    qy = (m12 + m21) / s;
    qz = 0.25 * s;
  }
  return normalizeQuat([qx, qy, qz, qw]);
}

/**
 * Rotation matrix from Euler XYZ (radians), column-major in the upper 3x3.
 * Matches Three.js Euler order "XYZ": R = Rx * Ry * Rz.
 */
function rotationEulerXYZ(rot: Vec3): number[] {
  const [x, y, z] = rot;
  const c1 = Math.cos(x), s1 = Math.sin(x);
  const c2 = Math.cos(y), s2 = Math.sin(y);
  const c3 = Math.cos(z), s3 = Math.sin(z);
  // columns 0, 1, 2 (row-major inside each column)
  return [
    c2 * c3, c1 * s3 + s1 * s2 * c3, s1 * s3 - c1 * s2 * c3,
    -c2 * s3, c1 * c3 - s1 * s2 * s3, s1 * c3 + c1 * s2 * s3,
    s2, -s1 * c2, c1 * c2,
  ];
}

function rotationQuat(q: Quat): number[] {
  const [x, y, z, w] = normalizeQuat(q);
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy),
    2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx),
    2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy),
  ];
}

export interface TransformInput {
  pos?: Vec3;
  rot?: Vec3;
  scale?: Vec3 | number;
  quat?: Quat;
}

/** Compose a column-major 4x4 matrix from translation, rotation and scale. */
export function composeMatrix(t: TransformInput = {}): Mat4 {
  const p = t.pos ?? [0, 0, 0];
  const s = typeof t.scale === "number" ? [t.scale, t.scale, t.scale] : (t.scale ?? [1, 1, 1]);
  const r = t.quat ? rotationQuat(t.quat) : rotationEulerXYZ(t.rot ?? [0, 0, 0]);
  return [
    r[0] * s[0], r[1] * s[0], r[2] * s[0], 0,
    r[3] * s[1], r[4] * s[1], r[5] * s[1], 0,
    r[6] * s[2], r[7] * s[2], r[8] * s[2], 0,
    p[0], p[1], p[2], 1,
  ];
}

export function transformPoint(m: Mat4, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

export function transformDirection(m: Mat4, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[4] * v[1] + m[8] * v[2],
    m[1] * v[0] + m[5] * v[1] + m[9] * v[2],
    m[2] * v[0] + m[6] * v[1] + m[10] * v[2],
  ];
}

/**
 * Inverse-transpose of the upper 3x3, returned row-major as 9 numbers.
 * Used to keep normals perpendicular under non-uniform scale.
 */
export function normalMatrix(m: Mat4): number[] {
  const a = m[0], b = m[4], c = m[8];
  const d = m[1], e = m[5], f = m[9];
  const g = m[2], h = m[6], i = m[10];
  const A = e * i - h * f;
  const B = c * h - b * i;
  const C = b * f - c * e;
  const det = a * A + d * B + g * C;
  if (Math.abs(det) < 1e-12) {
    return [a, b, c, d, e, f, g, h, i];
  }
  const inv = 1 / det;
  // inverse(M)^T = cofactor(M) / det, written row-major.
  const fg_di = f * g - d * i;
  const dh_eg = d * h - e * g;
  const ai_cg = a * i - c * g;
  const bg_ah = b * g - a * h;
  const cd_af = c * d - a * f;
  const ae_bd = a * e - b * d;
  return [
    A * inv, fg_di * inv, dh_eg * inv,
    B * inv, ai_cg * inv, bg_ah * inv,
    C * inv, cd_af * inv, ae_bd * inv,
  ];
}

export function applyNormalMatrix(nm: number[], v: Vec3): Vec3 {
  const x = nm[0] * v[0] + nm[1] * v[1] + nm[2] * v[2];
  const y = nm[3] * v[0] + nm[4] * v[1] + nm[5] * v[2];
  const z = nm[6] * v[0] + nm[7] * v[1] + nm[8] * v[2];
  const l = Math.hypot(x, y, z);
  if (l < 1e-12) return [0, 1, 0];
  return [x / l, y / l, z / l];
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------
// Colour helpers (sRGB <-> linear)
// ---------------------------------------------------------------------------


export type Rgb = [number, number, number];
export type ColorInput = string | [number, number, number];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Parse "#rgb" / "#rrggbb" or [r, g, b] (0-255) into sRGB 0..1. */
export function parseColor(input: ColorInput, label = "color"): Rgb {
  if (typeof input === "string") {
    let hex = input.trim();
    if (hex.startsWith("#")) hex = hex.slice(1);
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
      throw new Error(`${label}: invalid hex colour "${input}" (expected #rgb or #rrggbb)`);
    }
    return [
      parseInt(hex.slice(0, 2), 16) / 255,
      parseInt(hex.slice(2, 4), 16) / 255,
      parseInt(hex.slice(4, 6), 16) / 255,
    ];
  }
  if (Array.isArray(input) && input.length === 3) {
    const out = input.map((v) => {
      if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${label}: invalid RGB channel`);
      return clamp01(v / 255);
    });
    return [out[0], out[1], out[2]];
  }
  throw new Error(`${label}: expected "#rrggbb" or [r, g, b]`);
}

export function rgbToHex(rgb: Rgb): string {
  const h = (v: number) =>
    Math.round(clamp01(v) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`;
}

export function srgbToLinear(c: number): number {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  if (c <= 0) return 0;
  if (c >= 1) return 1;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function linearize(rgb: Rgb): Rgb {
  return [srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2])];
}

export function hexToLinear(hex: string): Rgb {
  return linearize(parseColor(hex));
}

export function hexToSrgb(hex: string): Rgb {
  return parseColor(hex);
}

// ---------------------------------------------------------------------------
// Scene description + compiler
// ---------------------------------------------------------------------------

import type { Geometry } from "./geometry.ts";

export type TextureKind =
  | "wood"
  | "metal"
  | "fabric"
  | "stone"
  | "brick"
  | "concrete"
  | "rust"
  | "leather"
  | "paint"
  | "checker"
  | "skin"
  | "nylon"
  | "ripstop"
  | "denim"
  | "rubber"
  | "camo";
export const TEXTURE_KINDS: TextureKind[] = [
  "wood", "metal", "fabric", "stone", "brick", "concrete", "rust", "leather", "paint", "checker",
  "skin", "nylon", "ripstop", "denim", "rubber", "camo",
];

/** Procedural PBR map set (0.2a: kinds only, resolved at build time). */
export interface MaterialMaps {
  albedo?: TextureKind;
  normal?: TextureKind;
  orm?: TextureKind;
  /** Normal map strength, default 1. */
  normalScale?: number;
}

export const MAP_SIZES = [256, 512, 1024, 2048] as const;
export type MapSize = (typeof MAP_SIZES)[number];
export const DEFAULT_MAP_SIZE: MapSize = 256;

/** Baked texture maps: raw RGBA pixels (size*size*4), sRGB albedo, OpenGL +Y normal, glTF ORM. */
export interface BakedMaps {
  size: MapSize;
  albedo?: Uint8Array;
  normal?: Uint8Array;
  orm?: Uint8Array;
}

export interface MaterialSpec {
  /** sRGB colour: "#rrggbb" or [r, g, b] in 0-255. */
  color: ColorInput;
  /** 0..1, default 0.78. */
  roughness?: number;
  /** 0..1, default 0. */
  metallic?: number;
  /** Optional sRGB glow colour. */
  emissive?: ColorInput;
  emissiveStrength?: number;
  /** 0..1, default 1. Values < 1 export as alphaMode BLEND. */
  alpha?: number;
  doubleSided?: boolean;
  /** Legacy 128px tileable albedo-only texture (also drawn in previews). */
  texture?: TextureKind;
  /** Procedural PBR maps: albedo / normal / ORM generated at mapSize. */
  maps?: MaterialMaps;
  /** Baked object-space-to-UV maps from bakeMaps(); override procedural maps in GLB/OBJ/preview. */
  baked?: BakedMaps;
  /** Generated map resolution, default 256 (256|512|1024|2048). */
  mapSize?: MapSize;
}

// Tileable procedural patterns (u, v wrap at 0..1; returns a 0..1 grey multiplier).
function texHash(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function texNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px, y = v * py;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  // u, v are normalised to [0, 1) by texturePattern, so x0/y0 are never negative
  // and one modulo is enough. The four lattice hashes are inlined: QuickJS (tiny
  // binary) calls this ~500k times per PBR-map recipe and call overhead dominates.
  const wx0 = x0 % px, wx1 = wx0 + 1 === px ? 0 : wx0 + 1;
  const wy0 = y0 % py, wy1 = wy0 + 1 === py ? 0 : wy0 + 1;
  const hs = Math.imul(seed, 1442695041);
  let h = (Math.imul(wx0, 374761393) + Math.imul(wy0, 668265263) + hs) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const a = (h >>> 0) / 4294967295;
  h = (Math.imul(wx1, 374761393) + Math.imul(wy0, 668265263) + hs) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const b = (h >>> 0) / 4294967295;
  h = (Math.imul(wx0, 374761393) + Math.imul(wy1, 668265263) + hs) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const c = (h >>> 0) / 4294967295;
  h = (Math.imul(wx1, 374761393) + Math.imul(wy1, 668265263) + hs) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  const d = (h >>> 0) / 4294967295;
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function texturePattern(kind: TextureKind, u: number, v: number): number {
  const uu = u - Math.floor(u), vv = v - Math.floor(v);
  switch (kind) {
    case "wood": {
      const wobble = (texNoise(uu, vv, 2, 2, 7) - 0.5) * 0.75 + (texNoise(uu, vv, 8, 8, 11) - 0.5) * 0.12;
      const grain = 0.5 + 0.5 * Math.sin((uu * 6 + wobble) * Math.PI * 2);
      const fine = texNoise(uu, vv, 16, 4, 23);
      return 0.66 + 0.24 * grain + 0.1 * fine;
    }
    case "metal": {
      const brushed = texNoise(uu, vv, 4, 64, 31) * 0.6 + texNoise(uu, vv, 2, 128, 37) * 0.4;
      const sheen = 0.5 + 0.5 * Math.sin(vv * Math.PI * 2 * 8 + texNoise(uu, vv, 4, 4, 41) * 2);
      return 0.74 + 0.18 * brushed + 0.08 * sheen;
    }
    case "fabric": {
      const a = Math.sin(uu * Math.PI * 2 * 24), b = Math.sin(vv * Math.PI * 2 * 24);
      const weave = 0.5 + 0.25 * (a + b) + 0.25 * a * b;
      const n = texNoise(uu, vv, 16, 16, 53);
      return 0.72 + 0.2 * weave + 0.08 * n;
    }
    case "stone": {
      const n = texNoise(uu, vv, 4, 4, 61) * 0.5 + texNoise(uu, vv, 8, 8, 67) * 0.3 + texNoise(uu, vv, 16, 16, 71) * 0.2;
      const crack = Math.abs(texNoise(uu, vv, 6, 6, 73) - 0.5) < 0.035 ? 0.78 : 1;
      return (0.64 + 0.34 * n) * crack;
    }
    case "brick": {
      // 8 courses x 4 stretchers per 2 m tile (~0.5 x 0.25 m bricks) with 3 cm mortar.
      const rows = 8, cols = 4;
      const row = Math.floor(vv * rows);
      const ucol = uu * cols + ((row & 1) ? 0.5 : 0);
      const col = Math.floor(ucol);
      const fu = ucol - col, fv = vv * rows - row;
      if (fu < 0.06 || fu > 0.94 || fv < 0.12 || fv > 0.88) {
        return 0.54 + 0.1 * texNoise(uu, vv, 24, 24, 151);
      }
      const cmod = ((col % cols) + cols) % cols;
      const tone = texHash(cmod, row, 149);
      const grain = texNoise(uu, vv, 24, 24, 151) * 0.6 + texNoise(uu, vv, 48, 48, 157) * 0.4;
      return 0.72 + 0.18 * tone + 0.1 * grain;
    }
    case "concrete": {
      const broad = texNoise(uu, vv, 3, 3, 113);
      const mid = texNoise(uu, vv, 10, 10, 127);
      const fine = texNoise(uu, vv, 32, 32, 131);
      const pore = texNoise(uu, vv, 40, 40, 137) < 0.06 ? 0.84 : 1;
      const pour = 0.5 + 0.5 * Math.sin((vv * 3 + texNoise(uu, vv, 4, 4, 139) * 0.8) * Math.PI * 2);
      return (0.72 + 0.16 * broad + 0.09 * mid + 0.05 * fine - 0.03 * pour) * pore;
    }
    case "rust": {
      const broad = texNoise(uu, vv, 3, 3, 83);
      const mid = texNoise(uu, vv, 9, 9, 89);
      const fine = texNoise(uu, vv, 24, 24, 97);
      const pit = texNoise(uu, vv, 48, 48, 101) < 0.14 ? 0.8 : 1;
      const flake = mid > 0.58 ? 0.88 : 1;
      return (0.58 + 0.24 * broad + 0.2 * mid + 0.08 * fine) * pit * flake;
    }
    case "leather": {
      const broad = texNoise(uu, vv, 4, 4, 157);
      const grain = texNoise(uu, vv, 28, 28, 163) * 0.6 + texNoise(uu, vv, 56, 56, 167) * 0.4;
      const crease = Math.abs(texNoise(uu, vv, 12, 12, 173) - 0.5) < 0.045 ? 0.86 : 1;
      return (0.68 + 0.18 * broad + 0.14 * grain) * crease;
    }
    case "paint": {
      // Subtle clear-coat / orange-peel variation for painted metal, cars and appliances.
      const peel = texNoise(uu, vv, 96, 96, 179);
      const flow = texNoise(uu, vv, 6, 6, 181);
      const fleck = texNoise(uu, vv, 48, 48, 191);
      return 0.9 + 0.055 * flow + 0.04 * (peel - 0.5) + 0.025 * (fleck - 0.5);
    }
    case "checker": {
      const cx = Math.floor(uu * 8), cy = Math.floor(vv * 8);
      return ((cx + cy) & 1) === 0 ? 0.84 : 0.58;
    }
    case "skin": {
      // Pores, fine cross-hatched creases and soft mottling (painted onto body meshes).
      const broad = texNoise(uu, vv, 4, 4, 211);
      const cell = texNoise(uu, vv, 32, 32, 223);
      const fine = texNoise(uu, vv, 72, 72, 227);
      const pore = texNoise(uu, vv, 112, 112, 229) < 0.32 ? 0.9 : 1;
      const crease = Math.abs(texNoise(uu, vv, 12, 12, 233) - 0.5) < 0.04 ? 0.93 : 1;
      return (0.64 + 0.2 * broad + 0.1 * cell + 0.08 * fine) * pore * crease;
    }
    case "nylon": {
      // Dense ballistic plain weave: 64 threads per tile with alternating over/under relief.
      const cu = uu * TAU * 64, cv = vv * TAU * 64;
      const warp = Math.sin(cu), weft = Math.sin(cv);
      const weave = 0.5 + 0.24 * (warp + weft) + 0.26 * warp * weft;
      const yarn = texNoise(uu, vv, 8, 32, 311) * 0.5 + texNoise(uu, vv, 32, 8, 313) * 0.5;
      return 0.6 + 0.3 * weave + 0.12 * yarn;
    }
    case "ripstop": {
      // Fine weave interrupted by a raised reinforcement grid every 8 threads (~2.5 cm).
      const cu = uu * TAU * 56, cv = vv * TAU * 56;
      const warp = Math.sin(cu), weft = Math.sin(cv);
      const weave = 0.5 + 0.25 * (warp + weft) + 0.25 * warp * weft;
      const gu = Math.abs(((uu * 8) % 1 + 1) % 1 - 0.5);
      const gv = Math.abs(((vv * 8) % 1 + 1) % 1 - 0.5);
      const grid = gu > 0.415 || gv > 0.415 ? 0.13 : 0;
      const slub = texNoise(uu, vv, 12, 12, 317);
      return 0.58 + 0.26 * weave + 0.1 * slub + grid;
    }
    case "denim": {
      // Indigo twill: diagonal 2/1 ribs with slubbed weft yarns.
      const diagonal = 0.5 + 0.5 * Math.sin((uu + vv) * TAU * 40);
      const weft = 0.5 + 0.5 * Math.sin(vv * TAU * 80);
      const slub = texNoise(uu, vv, 24, 4, 331) * 0.65 + texNoise(uu, vv, 4, 24, 337) * 0.35;
      return 0.56 + 0.18 * diagonal + 0.12 * weft + 0.16 * slub;
    }
    case "rubber": {
      // Matte moulded rubber: pebbled stipple over soft low-frequency undulation.
      const n = texNoise(uu, vv, 64, 64, 341) * 0.55 + texNoise(uu, vv, 24, 24, 343) * 0.3 + texNoise(uu, vv, 6, 6, 347) * 0.15;
      return 0.62 + 0.34 * n;
    }
    case "camo": {
      // Four-zone woodland camouflage (zone height; colour bands resolved in maps.ts).
      const n1 = texNoise(uu, vv, 3, 3, 271) * 0.62 + texNoise(uu, vv, 6, 6, 277) * 0.38;
      const n2 = texNoise(uu, vv, 3, 3, 281) * 0.62 + texNoise(uu, vv, 6, 6, 283) * 0.38;
      const fine = texNoise(uu, vv, 32, 32, 293);
      let zone = 0.24;
      if (n1 > 0.56 && n2 < 0.62) zone = 0.44;
      if (n2 > 0.55 && n1 < 0.6) zone = 0.64;
      if (n1 < 0.44 && n2 < 0.48) zone = 0.84;
      return zone + (fine - 0.5) * 0.05;
    }
  }
}

/** Box-projected UVs from a position/normal (1 world unit = 1 tile). */
export function boxUv(x: number, y: number, z: number, nx: number, ny: number, nz: number, scale = 1): [number, number] {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ay >= ax && ay >= az) return [x * scale, z * scale];
  if (ax >= az) return [z * scale, y * scale];
  return [x * scale, y * scale];
}

export type MaterialRef = string | MaterialSpec;
export type Transform = TransformInput;

export interface GroupNode {
  kind: "group";
  name: string;
  transform?: Transform;
  children: SceneNode[];
}

export interface BoneSpec {
  name: string;
  parent?: string;
  /** World rest position in metres. */
  pos?: Vec3;
  /** Local rest rotation (Euler XYZ radians). */
  rot?: Vec3;
}

export interface RigSpec {
  bones: BoneSpec[];
  /** Preview pose override: additive local Euler XYZ deltas per bone name. */
  pose?: Record<string, Vec3>;
}

export interface AnimationKey {
  /** Time in seconds from the start of the clip (0..duration, ascending). */
  t: number;
  /** Additive local Euler XYZ delta (radians) for rotation tracks. */
  rot?: Vec3;
  /** Additive local translation delta (metres) for translation tracks. */
  pos?: Vec3;
}

export interface AnimationTrack {
  bone: string;
  path?: "rotation" | "translation";
  keys: AnimationKey[];
}

export interface AnimationSpec {
  name: string;
  /** Clip length in seconds (> 0). */
  duration: number;
  loop?: boolean;
  tracks: AnimationTrack[];
}

export interface CompiledAnimationTrack {
  /** Rig bone index. */
  bone: number;
  boneName: string;
  path: "rotation" | "translation";
  /** Key times in seconds. */
  times: Float32Array;
  /** Quaternions (xyzw) for rotation tracks, translations (xyz) for translation tracks. */
  values: Float32Array;
}

export interface CompiledAnimation {
  name: string;
  duration: number;
  loop: boolean;
  tracks: CompiledAnimationTrack[];
}

/** true = all rig bones, string[] = allowed bone names, false = no skin. */
export type SkinSpec = boolean | string[];

export interface PartOptions {
  skin?: SkinSpec;
}

export interface PartNode {
  kind: "part";
  name: string;
  geometry: Geometry;
  material: MaterialRef;
  transform?: Transform;
  skin?: SkinSpec;
}

export interface AnchorNode {
  kind: "anchor";
  name: string;
  transform?: Transform;
}

export type SceneNode = GroupNode | PartNode | AnchorNode;
export type SceneChild = SceneNode | SceneChild[] | null | undefined | false;

export interface Budget {
  triangles?: number;
  bytes?: number;
  parts?: number;
  /** Longest bounding-box edge in metres. */
  maxDimension?: number;
  /** Optional cap on embedded texture/image bytes (checks only when set). */
  textureBytes?: number;
  /** Optional cap on embedded texture/image count (checks only when set). */
  textureCount?: number;
}

export const DEFAULT_BUDGET = {
  triangles: 40000,
  bytes: 2_000_000,
  parts: 400,
};

/** Named camera preset: world-space eye + look-at target + vertical FOV. */
export interface ViewPreset {
  eye: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees (default 45). */
  fov?: number;
}

export interface ResolvedView {
  name: string;
  eye: Vec3;
  target: Vec3;
  fov: number;
}

export interface AssetSpec {
  /** Machine id; also the default file name. [a-zA-Z0-9_-] */
  name: string;
  title?: string;
  description?: string;
  units?: string;
  palette?: Record<string, MaterialSpec>;
  budget?: Budget;
  /** Preview backdrop hex; default "#0d1a26". */
  background?: string;
  /** Named camera presets (hero angles, close-ups, interiors). */
  views?: Record<string, ViewPreset>;
  /** Optional skeleton for skinned parts. */
  rig?: RigSpec;
  /** Optional keyframe animation clips (glTF animations; requires a rig). */
  animations?: AnimationSpec[];
  build: () => SceneChild;
}

export interface AssetDef extends AssetSpec {
  tideforge: "asset-v1";
}

/** Declare a Tideforge asset recipe. */
export function defineAsset(spec: AssetSpec): AssetDef {
  if (!spec || typeof spec !== "object") throw new Error("defineAsset: expected an asset spec object");
  if (typeof spec.name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(spec.name)) {
    throw new Error(`defineAsset: name must match [a-zA-Z0-9][a-zA-Z0-9_-]*, got ${JSON.stringify(spec.name)}`);
  }
  if (typeof spec.build !== "function") throw new Error("defineAsset: build must be a function");
  return { ...spec, tideforge: "asset-v1" };
}

export function isAssetDef(value: unknown): value is AssetDef {
  return !!value && typeof value === "object" && (value as AssetDef).tideforge === "asset-v1";
}

function assertName(name: unknown, what: string): string {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error(`${what}: name must be a non-empty string`);
  }
  if (/[\u0000-\u001f]/.test(name)) throw new Error(`${what}: name "${name}" contains control characters`);
  return name.trim();
}

function flattenChildren(input: SceneChild): SceneNode[] {
  const out: SceneNode[] = [];
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const item of v) visit(item);
      return;
    }
    if (v === null || v === undefined || v === false) return;
    out.push(v as SceneNode);
  };
  visit(input);
  return out;
}

/** Compose a group node. Children arrays are flattened; null/false are skipped. */
export function group(name: string, children: SceneChild, transform: Transform = {}): GroupNode {
  return { kind: "group", name: assertName(name, "group"), children: flattenChildren(children), transform };
}

/** Compose a single-material mesh node. */
export function part(
  name: string,
  geometry: Geometry,
  material: MaterialRef,
  transform: Transform = {},
  opts?: PartOptions,
): PartNode {
  if (opts !== undefined && (!opts || typeof opts !== "object" || Array.isArray(opts))) {
    throw new Error("part: opts must be an object { skin? }");
  }
  return {
    kind: "part",
    name: assertName(name, "part"),
    geometry,
    material,
    transform,
    ...(opts?.skin !== undefined ? { skin: opts.skin } : {}),
  };
}

/** Compose a named empty anchor/socket node (exported to glTF and manifest). */
export function anchor(name: string, transform: Transform = {}): AnchorNode {
  return { kind: "anchor", name: assertName(name, "anchor"), transform };
}

/** Clone a node with an added transform. */
export function at<T extends SceneNode>(node: T, transform: Transform): T {
  return { ...node, transform: { ...(node.transform ?? {}), ...transform } };
}

/** Replace a node's transform. */
export function place<T extends SceneNode>(node: T, transform: Transform): T {
  return { ...node, transform };
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

export interface ResolvedMaterial {
  name: string;
  colorHex: string;
  srgb: Rgb;
  linear: Rgb;
  roughness: number;
  metallic: number;
  alpha: number;
  doubleSided: boolean;
  emissiveHex: string | null;
  emissiveLinear: Rgb | null;
  emissiveStrength: number;
  texture: TextureKind | null;
  maps: { albedo: TextureKind | null; normal: TextureKind | null; orm: TextureKind | null; normalScale: number };
  mapSize: MapSize;
  baked: { size: MapSize; albedo: Uint8Array | null; normal: Uint8Array | null; orm: Uint8Array | null };
}

export function resolveMaterialSpec(label: string, spec: MaterialSpec): ResolvedMaterial {
  if (!spec || typeof spec !== "object") throw new Error(`${label}: material must be an object`);
  if (spec.color === undefined) throw new Error(`${label}: material is missing "color"`);
  const srgb = parseColor(spec.color, `${label}.color`);
  const colorHex = rgbToHex(srgb);
  const roughness = clamp(spec.roughness ?? 0.78, 0.04, 1);
  const metallic = clamp(spec.metallic ?? 0, 0, 1);
  const alpha = clamp(spec.alpha ?? 1, 0, 1);
  const doubleSided = spec.doubleSided === true;
  let texture: TextureKind | null = null;
  if (spec.texture !== undefined) {
    if (!TEXTURE_KINDS.includes(spec.texture)) {
      throw new Error(`${label}: unknown texture "${spec.texture}" (allowed: ${TEXTURE_KINDS.join(", ")})`);
    }
    texture = spec.texture;
  }
  const validMap = (kind: unknown, field: string): TextureKind | null => {
    if (kind === undefined) return null;
    if (typeof kind !== "string" || !TEXTURE_KINDS.includes(kind as TextureKind)) {
      throw new Error(`${label}: unknown maps.${field} "${String(kind)}" (allowed: ${TEXTURE_KINDS.join(", ")})`);
    }
    return kind as TextureKind;
  };
  let maps = { albedo: null as TextureKind | null, normal: null as TextureKind | null, orm: null as TextureKind | null, normalScale: 1 };
  if (spec.maps !== undefined) {
    if (!spec.maps || typeof spec.maps !== "object" || Array.isArray(spec.maps)) {
      throw new Error(`${label}: maps must be an object { albedo?, normal?, orm?, normalScale? }`);
    }
    const normalScale = spec.maps.normalScale ?? 1;
    if (typeof normalScale !== "number" || !Number.isFinite(normalScale) || normalScale < 0) {
      throw new Error(`${label}: maps.normalScale must be a non-negative finite number`);
    }
    maps = {
      albedo: validMap(spec.maps.albedo, "albedo"),
      normal: validMap(spec.maps.normal, "normal"),
      orm: validMap(spec.maps.orm, "orm"),
      normalScale,
    };
  }
  let mapSize: MapSize = DEFAULT_MAP_SIZE;
  if (spec.mapSize !== undefined) {
    if (!MAP_SIZES.includes(spec.mapSize)) {
      throw new Error(`${label}: mapSize must be one of ${MAP_SIZES.join(", ")}`);
    }
    mapSize = spec.mapSize;
  }
  let baked = { size: MAP_SIZES[0] as MapSize, albedo: null as Uint8Array | null, normal: null as Uint8Array | null, orm: null as Uint8Array | null };
  if (spec.baked !== undefined) {
    const b = spec.baked as BakedMaps;
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Error(`${label}: baked must be an object { size, albedo?, normal?, orm? }`);
    if (!MAP_SIZES.includes(b.size)) throw new Error(`${label}: baked.size must be one of ${MAP_SIZES.join(", ")}`);
    const need = b.size * b.size * 4;
    const pick = (v: unknown, field: string): Uint8Array | null => {
      if (v === undefined || v === null) return null;
      const bytes = v as Uint8Array;
      if (typeof bytes !== "object" || typeof (bytes as { length?: unknown }).length !== "number" || bytes.length !== need) {
        throw new Error(`${label}: baked.${field} must be ${need} RGBA bytes (${b.size}x${b.size}x4)`);
      }
      return bytes;
    };
    baked = { size: b.size, albedo: pick(b.albedo, "albedo"), normal: pick(b.normal, "normal"), orm: pick(b.orm, "orm") };
    if (!baked.albedo && !baked.normal && !baked.orm) throw new Error(`${label}: baked needs at least one of albedo/normal/orm`);
  }
  let emissiveHex: string | null = null;
  let emissiveLinear: Rgb | null = null;
  let emissiveStrength = 0;
  if (spec.emissive !== undefined) {
    const e = parseColor(spec.emissive, `${label}.emissive`);
    emissiveHex = rgbToHex(e);
    emissiveLinear = linearize(e);
    emissiveStrength = Math.max(0, spec.emissiveStrength ?? 1);
  }
  return {
    name: label,
    colorHex,
    srgb,
    linear: linearize(srgb),
    roughness,
    metallic,
    alpha,
    doubleSided,
    emissiveHex,
    emissiveLinear,
    emissiveStrength,
    texture,
    maps,
    mapSize,
    baked,
  };
}

function hashBytes(bytes: Uint8Array | null): number {
  if (!bytes) return 0;
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function materialSignature(m: ResolvedMaterial): string {
  return JSON.stringify([
    m.colorHex,
    m.roughness,
    m.metallic,
    m.alpha,
    m.doubleSided,
    m.emissiveHex,
    m.emissiveStrength,
    m.texture,
    m.maps.albedo,
    m.maps.normal,
    m.maps.orm,
    m.maps.normalScale,
    m.mapSize,
    m.baked.size,
    hashBytes(m.baked.albedo),
    hashBytes(m.baked.normal),
    hashBytes(m.baked.orm),
  ]);
}

// ---------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------

export interface TRS {
  t: Vec3;
  q: Quat;
  s: Vec3;
}

function normalizeTransform(transform: Transform | undefined, ctx: string): TRS {
  const tr = transform ?? {};
  const pos = tr.pos ?? [0, 0, 0];
  const scaleIn = tr.scale ?? [1, 1, 1];
  const scale: Vec3 = typeof scaleIn === "number" ? [scaleIn, scaleIn, scaleIn] : scaleIn;
  if (pos.length !== 3 || pos.some((v) => !Number.isFinite(v))) throw new Error(`${ctx}: pos must be three finite numbers`);
  if (scale.length !== 3 || scale.some((v) => !Number.isFinite(v) || v === 0)) {
    throw new Error(`${ctx}: scale must be non-zero finite number(s)`);
  }
  let q: Quat;
  if (tr.quat) {
    if (tr.quat.length !== 4 || tr.quat.some((v) => !Number.isFinite(v))) throw new Error(`${ctx}: quat must be four finite numbers`);
    q = normalizeQuat(tr.quat);
  } else {
    const rot = tr.rot ?? [0, 0, 0];
    if (rot.length !== 3 || rot.some((v) => !Number.isFinite(v))) throw new Error(`${ctx}: rot must be three finite radians`);
    q = quatFromEulerXYZ(rot);
  }
  // Keep -0 out of serialized JSON.
  const clean = (a: Vec3): Vec3 => [a[0] + 0, a[1] + 0, a[2] + 0];
  return { t: clean([pos[0], pos[1], pos[2]]), q, s: clean([scale[0], scale[1], scale[2]]) };
}

function trsMatrix(trs: TRS): Mat4 {
  return composeMatrix({ pos: trs.t, quat: trs.q, scale: trs.s });
}

function validateGeometry(geometry: Geometry, ctx: string): void {
  if (!geometry || typeof geometry !== "object") throw new Error(`${ctx}: geometry is missing`);
  const { positions, normals, indices } = geometry;
  if (!(positions instanceof Float32Array) || !(normals instanceof Float32Array) || !(indices instanceof Uint32Array)) {
    throw new Error(`${ctx}: geometry must have Float32Array positions/normals and Uint32Array indices`);
  }
  if (positions.length === 0 || positions.length % 3 !== 0) throw new Error(`${ctx}: positions must be a non-empty multiple of 3`);
  if (normals.length !== positions.length) throw new Error(`${ctx}: normals length must match positions`);
  if (indices.length === 0 || indices.length % 3 !== 0) throw new Error(`${ctx}: indices must be a non-empty multiple of 3`);
  const vCount = positions.length / 3;
  for (let i = 0; i < positions.length; i++) {
    if (!Number.isFinite(positions[i])) throw new Error(`${ctx}: non-finite position at component ${i}`);
  }
  for (let i = 0; i < normals.length; i++) {
    if (!Number.isFinite(normals[i])) throw new Error(`${ctx}: non-finite normal at component ${i}`);
  }
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= vCount) throw new Error(`${ctx}: index ${indices[i]} at ${i} exceeds vertex count ${vCount}`);
  }
  if (geometry.uv !== undefined) {
    if (!(geometry.uv instanceof Float32Array) || geometry.uv.length !== vCount * 2) {
      throw new Error(`${ctx}: uv must be a Float32Array with 2 values per vertex (${vCount * 2})`);
    }
    for (let i = 0; i < geometry.uv.length; i++) {
      if (!Number.isFinite(geometry.uv[i])) throw new Error(`${ctx}: non-finite uv at component ${i}`);
    }
  }
  if (geometry.tangents !== undefined) {
    if (!(geometry.tangents instanceof Float32Array) || geometry.tangents.length !== vCount * 4) {
      throw new Error(`${ctx}: tangents must be a Float32Array with 4 values per vertex (${vCount * 4})`);
    }
    for (let i = 0; i < geometry.tangents.length; i++) {
      if (!Number.isFinite(geometry.tangents[i])) throw new Error(`${ctx}: non-finite tangent at component ${i}`);
    }
  }
}

export interface CompiledSkinWeights {
  /** 4 joint indices per vertex (rig bone indices, 0..boneCount-1). */
  joints: Uint16Array;
  /** 4 normalized weights per vertex; unused slots are 0. */
  weights: Float32Array;
}

export interface CompiledPart {
  name: string;
  path: string;
  geometry: Geometry;
  material: number;
  trs: TRS;
  localMatrix: Mat4;
  worldMatrix: Mat4;
  normalMatrix: number[];
  skin?: CompiledSkinWeights;
}

export interface CompiledBone {
  name: string;
  /** Parent bone index, or -1 for a root bone. */
  parent: number;
  children: number[];
  /** World rest position (metres). */
  pos: Vec3;
  /** Local rest rotation (Euler XYZ radians). */
  rot: Vec3;
  /** Local translation relative to the parent rest orientation. */
  localTranslation: Vec3;
  /** Local rest rotation quaternion. */
  localQuat: Quat;
  worldRestMatrix: Mat4;
  inverseBindMatrix: Mat4;
}

export interface CompiledRig {
  bones: CompiledBone[];
  roots: number[];
  /** Sanitized preview pose override (additive local Euler XYZ deltas). */
  pose: Record<string, Vec3>;
}

export interface CompiledAnchor {
  name: string;
  path: string;
  /** World-space anchor origin at rest. */
  pos: Vec3;
  /** World-space anchor orientation quaternion at rest. */
  quat: Quat;
}

export interface RigSummary {
  bones: number;
  roots: number;
  skinnedParts: number;
  maxInfluences: number;
  weightSumErrors: number;
  unusedBones: number;
  pose?: Record<string, Vec3>;
}

export interface CompiledNode {
  kind: "group" | "part" | "anchor";
  name: string;
  trs: TRS;
  matrix: Mat4;
  worldMatrix: Mat4;
  children: CompiledNode[];
  partIndex?: number;
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
  size: Vec3;
  center: Vec3;
}

export interface AssetStats {
  triangles: number;
  vertices: number;
  parts: number;
  nodes: number;
  materials: number;
  drawCalls: number;
}

export interface ResolvedBudget {
  triangles: number;
  bytes: number;
  parts: number;
  maxDimension?: number;
  textureBytes?: number;
  textureCount?: number;
}

export interface CompiledAsset {
  name: string;
  title: string;
  description: string;
  units: string;
  background: string;
  root: CompiledNode;
  parts: CompiledPart[];
  materials: ResolvedMaterial[];
  views: ResolvedView[];
  bounds: Bounds;
  stats: AssetStats;
  budget: ResolvedBudget;
  rig?: CompiledRig;
  anchors?: CompiledAnchor[];
  animations?: CompiledAnimation[];
}

const IDENTITY_TRS: TRS = { t: [0, 0, 0], q: [0, 0, 0, 1], s: [1, 1, 1] };

const DEFAULT_VIEW_FOV = 45;

function resolveViews(input: AssetSpec["views"]): ResolvedView[] {
  if (input === undefined) return [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("views: must be an object of { name: { eye, target, fov? } }");
  }
  const out: ResolvedView[] = [];
  for (const [rawName, preset] of Object.entries(input)) {
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name) throw new Error("views: camera name must be non-empty");
    if (/[\u0000-\u001f]/.test(name)) throw new Error(`views.${name}: name contains control characters`);
    if (!preset || typeof preset !== "object") throw new Error(`views.${name}: must be { eye, target, fov? }`);
    const vec = (v: unknown, label: string): Vec3 => {
      if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
        throw new Error(`views.${name}.${label}: must be three finite numbers [x, y, z]`);
      }
      return [v[0] + 0, v[1] + 0, v[2] + 0];
    };
    const eye = vec(preset.eye, "eye");
    const target = vec(preset.target, "target");
    if (vec3Dist(eye, target) < 1e-6) throw new Error(`views.${name}: eye and target must differ`);
    const fov = preset.fov ?? DEFAULT_VIEW_FOV;
    if (typeof fov !== "number" || !Number.isFinite(fov) || fov <= 0 || fov >= 180) {
      throw new Error(`views.${name}.fov: must be a number between 0 and 180 degrees`);
    }
    out.push({ name, eye, target, fov });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rig / skin compilation helpers
// ---------------------------------------------------------------------------

function rotateVecByQuat(q: Quat, v: Vec3): Vec3 {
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

function quatConjugate(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

/** Inverse of a rigid (rotation + translation, no scale) column-major matrix. */
function invertRigidMat4(m: Mat4): Mat4 {
  const tx = m[12], ty = m[13], tz = m[14];
  return [
    m[0], m[4], m[8], 0,
    m[1], m[5], m[9], 0,
    m[2], m[6], m[10], 0,
    -(m[0] * tx + m[1] * ty + m[2] * tz),
    -(m[4] * tx + m[5] * ty + m[6] * tz),
    -(m[8] * tx + m[9] * ty + m[10] * tz),
    1,
  ];
}

function cleanVec3(v: Vec3): Vec3 {
  return [v[0] + 0, v[1] + 0, v[2] + 0];
}

function parseVec3(v: unknown, label: string): Vec3 {
  if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
    throw new Error(`${label}: must be three finite numbers [x, y, z]`);
  }
  return cleanVec3([v[0], v[1], v[2]]);
}

function compileRigSpec(spec: RigSpec | undefined): CompiledRig | null {
  if (spec === undefined) return null;
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    throw new Error("rig: must be an object { bones: [...], pose? }");
  }
  if (!Array.isArray(spec.bones) || spec.bones.length === 0) {
    throw new Error("rig.bones: must be a non-empty array");
  }
  if (spec.bones.length > 65535) throw new Error("rig.bones: at most 65535 bones are supported");

  const raw: Array<{ name: string; parentName?: string; pos: Vec3; rot: Vec3 }> = [];
  const byName = new Map<string, number>();
  for (let i = 0; i < spec.bones.length; i++) {
    const b = spec.bones[i];
    if (!b || typeof b !== "object" || Array.isArray(b)) {
      throw new Error(`rig.bones[${i}]: must be an object { name, parent?, pos?, rot? }`);
    }
    const name = assertName(b.name, `rig.bones[${i}]`);
    if (byName.has(name)) throw new Error(`rig: duplicate bone name "${name}"`);
    let parentName: string | undefined;
    if (b.parent !== undefined) {
      if (typeof b.parent !== "string" || b.parent.trim().length === 0) {
        throw new Error(`rig bone "${name}": parent must be a non-empty bone name`);
      }
      parentName = b.parent.trim();
      if (parentName === name) throw new Error(`rig bone "${name}": parent cannot be itself`);
    }
    const pos = b.pos === undefined ? [0, 0, 0] as Vec3 : parseVec3(b.pos, `rig bone "${name}".pos`);
    const rot = b.rot === undefined ? [0, 0, 0] as Vec3 : parseVec3(b.rot, `rig bone "${name}".rot`);
    byName.set(name, i);
    raw.push({ name, parentName, pos, rot });
  }

  const parent: number[] = raw.map((b) => {
    if (b.parentName === undefined) return -1;
    const pi = byName.get(b.parentName);
    if (pi === undefined) throw new Error(`rig bone "${b.name}": unknown parent "${b.parentName}"`);
    return pi;
  });
  const children: number[][] = raw.map(() => []);
  const roots: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (parent[i] < 0) roots.push(i);
    else children[parent[i]].push(i);
  }
  for (let i = 0; i < raw.length; i++) {
    const seen = new Set<number>();
    let cur = i;
    while (cur >= 0) {
      if (seen.has(cur)) throw new Error(`rig: bone hierarchy has a cycle through "${raw[cur].name}"`);
      seen.add(cur);
      cur = parent[cur];
    }
  }

  const pose: Record<string, Vec3> = {};
  if (spec.pose !== undefined) {
    if (!spec.pose || typeof spec.pose !== "object" || Array.isArray(spec.pose)) {
      throw new Error("rig.pose: must be an object mapping bone names to [x, y, z] Euler radians");
    }
    for (const key of Object.keys(spec.pose)) {
      if (!byName.has(key)) throw new Error(`rig.pose: unknown bone "${key}"`);
    }
    for (const b of raw) {
      if (Object.prototype.hasOwnProperty.call(spec.pose, b.name)) {
        pose[b.name] = parseVec3(spec.pose[b.name], `rig.pose.${b.name}`);
      }
    }
  }

  const worldQ: Quat[] = new Array<Quat>(raw.length);
  const visiting = new Array<boolean>(raw.length).fill(false);
  const computeQ = (i: number): Quat => {
    const cached = worldQ[i];
    if (cached) return cached;
    if (visiting[i]) throw new Error(`rig: bone hierarchy has a cycle through "${raw[i].name}"`);
    visiting[i] = true;
    const p = parent[i];
    const parentQ: Quat = p >= 0 ? computeQ(p) : [0, 0, 0, 1];
    const q = quatMultiply(parentQ, quatFromEulerXYZ(raw[i].rot));
    worldQ[i] = q;
    visiting[i] = false;
    return q;
  };
  for (let i = 0; i < raw.length; i++) computeQ(i);

  const bones: CompiledBone[] = raw.map((b, i) => {
    const p = parent[i];
    const localQuat = quatFromEulerXYZ(b.rot);
    let localTranslation: Vec3;
    if (p < 0) {
      localTranslation = cleanVec3([b.pos[0], b.pos[1], b.pos[2]]);
    } else {
      const delta: Vec3 = [
        b.pos[0] - raw[p].pos[0],
        b.pos[1] - raw[p].pos[1],
        b.pos[2] - raw[p].pos[2],
      ];
      localTranslation = cleanVec3(rotateVecByQuat(quatConjugate(worldQ[p]), delta));
    }
    const worldRestMatrix = composeMatrix({ pos: b.pos, quat: worldQ[i] });
    return {
      name: b.name,
      parent: p,
      children: children[i],
      pos: cleanVec3(b.pos),
      rot: cleanVec3(b.rot),
      localTranslation,
      localQuat,
      worldRestMatrix,
      inverseBindMatrix: invertRigidMat4(worldRestMatrix),
    };
  });
  return { bones, roots, pose };
}

/** Bone world matrices with the compiled rig pose applied (additive local Euler deltas). */
export function computeBoneWorldMatrices(rig: CompiledRig): Mat4[] {
  const n = rig.bones.length;
  const out = new Array<Mat4>(n);
  const compute = (i: number): Mat4 => {
    const cached = out[i];
    if (cached) return cached;
    const bone = rig.bones[i];
    const parentM = bone.parent >= 0 ? compute(bone.parent) : mat4Identity();
    const delta = Object.prototype.hasOwnProperty.call(rig.pose, bone.name) ? rig.pose[bone.name] : undefined;
    const q = delta ? quatMultiply(bone.localQuat, quatFromEulerXYZ(delta)) : bone.localQuat;
    const localM = composeMatrix({ pos: bone.localTranslation, quat: q });
    const worldM = mat4Multiply(parentM, localM);
    out[i] = worldM;
    return worldM;
  };
  for (let i = 0; i < n; i++) compute(i);
  return out;
}

function distPointSegment(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const denom = abx * abx + aby * aby + abz * abz;
  if (denom < 1e-20) return Math.hypot(apx, apy, apz);
  let t = (apx * abx + apy * aby + apz * abz) / denom;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(
    p[0] - (a[0] + abx * t),
    p[1] - (a[1] + aby * t),
    p[2] - (a[2] + abz * t),
  );
}

function boneDistance(p: Vec3, rig: CompiledRig, boneIndex: number): number {
  const bone = rig.bones[boneIndex];
  if (bone.children.length === 0) {
    return Math.hypot(p[0] - bone.pos[0], p[1] - bone.pos[1], p[2] - bone.pos[2]);
  }
  let best = Infinity;
  for (const childIndex of bone.children) {
    const child = rig.bones[childIndex];
    const d = distPointSegment(p, bone.pos, child.pos);
    if (d < best) best = d;
  }
  return best;
}

function resolveSkinBones(skin: SkinSpec | undefined, rig: CompiledRig | null, path: string): number[] | null {
  if (skin === undefined || skin === false) return null;
  if (rig === null) throw new Error(`${path}: skin requested but asset has no rig`);
  if (skin === true) return rig.bones.map((_, i) => i);
  if (!Array.isArray(skin)) throw new Error(`${path}: skin must be true, false or an array of bone names`);
  if (skin.length === 0) throw new Error(`${path}: skin bone list must not be empty`);
  const byName = new Map<string, number>();
  for (let i = 0; i < rig.bones.length; i++) byName.set(rig.bones[i].name, i);
  const allowed = new Set<number>();
  for (const entry of skin) {
    if (typeof entry !== "string" || entry.trim().length === 0) {
      throw new Error(`${path}: skin bone names must be non-empty strings`);
    }
    const name = entry.trim();
    const idx = byName.get(name);
    if (idx === undefined) throw new Error(`${path}: skin references unknown bone "${entry}"`);
    allowed.add(idx);
  }
  return rig.bones.map((_, i) => i).filter((i) => allowed.has(i));
}

function compileAnimations(specs: AnimationSpec[] | undefined, rig: CompiledRig | null): CompiledAnimation[] {
  if (specs === undefined) return [];
  if (!Array.isArray(specs)) throw new Error("animations: must be an array of clips");
  if (specs.length > 0 && !rig) throw new Error("animations: asset needs a rig to animate");
  const names = new Set<string>();
  return specs.map((spec, ai) => {
    const label = `animations[${ai}]`;
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) throw new Error(`${label}: must be an object { name, duration, tracks }`);
    const name = assertName(spec.name, label);
    if (names.has(name)) throw new Error(`${label}: duplicate animation name "${name}"`);
    names.add(name);
    if (typeof spec.duration !== "number" || !Number.isFinite(spec.duration) || spec.duration <= 0) {
      throw new Error(`${label}.duration: must be a positive finite number of seconds`);
    }
    if (!Array.isArray(spec.tracks) || spec.tracks.length === 0) throw new Error(`${label}.tracks: must be a non-empty array`);
    const tracks: CompiledAnimationTrack[] = spec.tracks.map((tr, ti) => {
      const tl = `${label}.tracks[${ti}]`;
      if (!tr || typeof tr !== "object" || Array.isArray(tr)) throw new Error(`${tl}: must be an object { bone, path?, keys }`);
      const boneIndex = rig!.bones.findIndex((b) => b.name === tr.bone);
      if (boneIndex < 0) throw new Error(`${tl}: unknown bone "${String(tr.bone)}"`);
      const path = tr.path ?? "rotation";
      if (path !== "rotation" && path !== "translation") throw new Error(`${tl}.path: must be "rotation" or "translation"`);
      if (!Array.isArray(tr.keys) || tr.keys.length === 0) throw new Error(`${tl}.keys: must be a non-empty array`);
      const bone = rig!.bones[boneIndex];
      const stride = path === "rotation" ? 4 : 3;
      const times = new Float32Array(tr.keys.length);
      const values = new Float32Array(tr.keys.length * stride);
      let prev = -Infinity;
      for (let k = 0; k < tr.keys.length; k++) {
        const key = tr.keys[k];
        const kl = `${tl}.keys[${k}]`;
        if (!key || typeof key !== "object" || Array.isArray(key)) throw new Error(`${kl}: must be an object { t, rot? | pos? }`);
        if (typeof key.t !== "number" || !Number.isFinite(key.t) || key.t < -1e-9 || key.t > spec.duration + 1e-9) {
          throw new Error(`${kl}.t: must be within 0..duration`);
        }
        if (key.t < prev - 1e-9) throw new Error(`${tl}: keys must be sorted by ascending t`);
        prev = key.t;
        times[k] = Math.max(0, key.t);
        if (path === "rotation") {
          const d = key.rot;
          if (!Array.isArray(d) || d.length !== 3 || d.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
            throw new Error(`${kl}.rot: must be three finite Euler delta numbers [x, y, z]`);
          }
          const q = quatMultiply(bone.localQuat, quatFromEulerXYZ([d[0] + 0, d[1] + 0, d[2] + 0]));
          values[k * 4] = q[0]; values[k * 4 + 1] = q[1]; values[k * 4 + 2] = q[2]; values[k * 4 + 3] = q[3];
        } else {
          const d = key.pos;
          if (!Array.isArray(d) || d.length !== 3 || d.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
            throw new Error(`${kl}.pos: must be three finite translation delta numbers [x, y, z]`);
          }
          values[k * 3] = bone.localTranslation[0] + d[0];
          values[k * 3 + 1] = bone.localTranslation[1] + d[1];
          values[k * 3 + 2] = bone.localTranslation[2] + d[2];
        }
      }
      return { bone: boneIndex, boneName: bone.name, path, times, values };
    });
    return { name, duration: spec.duration, loop: spec.loop === true, tracks };
  });
}

function computeSkinWeights(
  rig: CompiledRig,
  allowed: number[],
  geometry: Geometry,
  worldMatrix: Mat4,
): CompiledSkinWeights {
  const vCount = geometry.positions.length / 3;
  const joints = new Uint16Array(vCount * 4);
  const weights = new Float32Array(vCount * 4);
  if (allowed.length === 1) {
    const joint = allowed[0];
    for (let i = 0; i < vCount; i++) {
      joints[i * 4] = joint;
      weights[i * 4] = 1;
    }
    return { joints, weights };
  }
  const ranked: Array<{ joint: number; weight: number }> = [];
  for (let i = 0; i < vCount; i++) {
    const wp = transformPoint(worldMatrix, [
      geometry.positions[i * 3],
      geometry.positions[i * 3 + 1],
      geometry.positions[i * 3 + 2],
    ]);
    ranked.length = 0;
    for (const joint of allowed) {
      const d = boneDistance(wp, rig, joint);
      ranked.push({ joint, weight: 1 / Math.pow(d + 0.02, 3) });
    }
    ranked.sort((a, b) => b.weight - a.weight || a.joint - b.joint);
    const top = ranked.slice(0, 4);
    const maxWeight = top[0].weight;
    const kept = top.filter((x) => x.weight > maxWeight * 1e-4);
    let sum = 0;
    for (const x of kept) sum += x.weight;
    for (let k = 0; k < kept.length; k++) {
      joints[i * 4 + k] = kept[k].joint;
      weights[i * 4 + k] = kept[k].weight / sum;
    }
  }
  return { joints, weights };
}

/** Rig stats computed from compiled bone data and skin weights (null for non-rig assets). */
export function rigSummary(asset: CompiledAsset): RigSummary | null {
  const rig = asset.rig;
  if (!rig) return null;
  let skinnedParts = 0;
  let maxInfluences = 0;
  let weightSumErrors = 0;
  const used = new Set<number>();
  for (const part of asset.parts) {
    if (!part.skin) continue;
    skinnedParts++;
    const vCount = part.skin.joints.length / 4;
    for (let v = 0; v < vCount; v++) {
      let sum = 0;
      let count = 0;
      let bad = false;
      for (let k = 0; k < 4; k++) {
        const w = part.skin.weights[v * 4 + k];
        const j = part.skin.joints[v * 4 + k];
        if (!Number.isFinite(w) || w < 0 || !Number.isInteger(j) || j < 0 || j >= rig.bones.length) {
          bad = true;
          continue;
        }
        sum += w;
        if (w > 1e-6) {
          count++;
          used.add(j);
        }
      }
      if (count > maxInfluences) maxInfluences = count;
      if (bad || !Number.isFinite(sum) || Math.abs(sum - 1) > 1e-3) weightSumErrors++;
    }
  }
  const out: RigSummary = {
    bones: rig.bones.length,
    roots: rig.roots.length,
    skinnedParts,
    maxInfluences,
    weightSumErrors,
    unusedBones: rig.bones.length - used.size,
  };
  if (Object.keys(rig.pose).length > 0) out.pose = rig.pose;
  return out;
}

export function compileAsset(spec: AssetSpec): CompiledAsset {
  if (!spec || typeof spec !== "object") throw new Error("compileAsset: expected an asset spec");
  if (typeof spec.name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(spec.name)) {
    throw new Error(`Asset name must match [a-zA-Z0-9][a-zA-Z0-9_-]* (got ${JSON.stringify(spec.name)})`);
  }

  const materials: ResolvedMaterial[] = [];
  const materialBySig = new Map<string, number>();
  const paletteResolved = new Map<string, { resolved: ResolvedMaterial; sig: string }>();
  const paletteBySig = new Map<string, string>();

  for (const [key, materialSpec] of Object.entries(spec.palette ?? {})) {
    const resolved = resolveMaterialSpec(key, materialSpec);
    const sig = materialSignature(resolved);
    paletteResolved.set(key, { resolved, sig });
    if (!paletteBySig.has(sig)) paletteBySig.set(sig, key);
  }

  function materialIndex(ref: MaterialRef, ctx: string): number {
    let resolved: ResolvedMaterial;
    let sig: string;
    if (typeof ref === "string") {
      const hit = paletteResolved.get(ref);
      if (!hit) {
        const keys = [...paletteResolved.keys()];
        throw new Error(`${ctx}: unknown palette material "${ref}" (palette has: ${keys.length ? keys.join(", ") : "no entries"})`);
      }
      resolved = { ...hit.resolved };
      sig = hit.sig;
    } else if (ref && typeof ref === "object") {
      resolved = resolveMaterialSpec("", ref);
      sig = materialSignature(resolved);
      const paletteName = paletteBySig.get(sig);
      if (paletteName) resolved.name = paletteName;
      else resolved.name = `mat_${resolved.colorHex.slice(1)}`;
    } else {
      throw new Error(`${ctx}: material must be a palette key or { color, ... }`);
    }
    const existing = materialBySig.get(sig);
    if (existing !== undefined) return existing;
    if (resolved.name && materials.some((m) => m.name === resolved.name)) {
      let n = 2;
      while (materials.some((m) => m.name === `${resolved.name}_${n}`)) n++;
      resolved.name = `${resolved.name}_${n}`;
    }
    const index = materials.length;
    materials.push(resolved);
    materialBySig.set(sig, index);
    return index;
  }

  const parts: CompiledPart[] = [];
  const names = new Set<string>();
  const anchors: CompiledAnchor[] = [];
  const rig = compileRigSpec(spec.rig);
  const animations = compileAnimations(spec.animations, rig);
  let nodeCount = 0;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];

  function walk(node: SceneNode, parentWorld: Mat4, parentQuat: Quat, parentPath: string): CompiledNode {
    if (!node || typeof node !== "object") throw new Error(`${parentPath}: child node is not an object`);
    const name = assertName(node.name, `node under ${parentPath}`);
    const path = `${parentPath}/${name}`;
    if (names.has(name)) {
      throw new Error(`Duplicate node name "${name}" at ${path}; every group and part needs a unique name`);
    }
    names.add(name);
    nodeCount++;
    const trs = normalizeTransform(node.transform, path);
    const matrix = trsMatrix(trs);
    const worldMatrix = mat4Multiply(parentWorld, matrix);
    const worldQuat = quatMultiply(parentQuat, trs.q);

    if (node.kind === "group") {
      if (!Array.isArray(node.children)) throw new Error(`${path}: group children must be an array`);
      const children = node.children.map((c) => walk(c, worldMatrix, worldQuat, path));
      return { kind: "group", name, trs, matrix, worldMatrix, children };
    }
    if (node.kind === "anchor") {
      const wp = transformPoint(worldMatrix, [0, 0, 0]);
      anchors.push({
        name,
        path,
        pos: cleanVec3(wp),
        quat: [worldQuat[0] + 0, worldQuat[1] + 0, worldQuat[2] + 0, worldQuat[3] + 0],
      });
      return { kind: "anchor", name, trs, matrix, worldMatrix, children: [] };
    }
    if (node.kind === "part") {
      validateGeometry(node.geometry, path);
      const matIndex = materialIndex(node.material, path);
      const allowed = resolveSkinBones(node.skin, rig, path);
      const skin = allowed && rig ? computeSkinWeights(rig, allowed, node.geometry, worldMatrix) : undefined;
      const partIndex = parts.length;
      const geometry = node.geometry;
      const worldPos = new Float32Array(geometry.positions.length);
      for (let i = 0; i < geometry.positions.length; i += 3) {
        const p = transformPoint(worldMatrix, [
          geometry.positions[i],
          geometry.positions[i + 1],
          geometry.positions[i + 2],
        ]);
        worldPos[i] = p[0];
        worldPos[i + 1] = p[1];
        worldPos[i + 2] = p[2];
        if (p[0] < min[0]) min[0] = p[0];
        if (p[1] < min[1]) min[1] = p[1];
        if (p[2] < min[2]) min[2] = p[2];
        if (p[0] > max[0]) max[0] = p[0];
        if (p[1] > max[1]) max[1] = p[1];
        if (p[2] > max[2]) max[2] = p[2];
      }
      parts.push({
        name,
        path,
        geometry,
        material: matIndex,
        trs,
        localMatrix: matrix,
        worldMatrix,
        normalMatrix: normalMatrix(worldMatrix),
        ...(skin ? { skin } : {}),
      });
      return { kind: "part", name, trs, matrix, worldMatrix, children: [], partIndex };
    }
    throw new Error(`${path}: unknown node kind ${JSON.stringify((node as { kind?: unknown }).kind)}`);
  }

  // Root node carries the asset name and identity transform.
  names.add(spec.name);
  nodeCount = 1;
  const rootWorld = mat4Identity();
  const identityQuat: Quat = [0, 0, 0, 1];
  const built = flattenChildren(spec.build());
  if (built.length === 0) throw new Error(`Asset "${spec.name}" build() returned no nodes`);
  const rootChildren = built.map((c) => walk(c, rootWorld, identityQuat, spec.name));
  const root: CompiledNode = {
    kind: "group",
    name: spec.name,
    trs: IDENTITY_TRS,
    matrix: mat4Identity(),
    worldMatrix: rootWorld,
    children: rootChildren,
  };
  if (parts.length === 0) throw new Error(`Asset "${spec.name}" contains no parts`);
  if (rig) nodeCount += rig.bones.length;

  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  validateGeometryTransformations(parts);

  let triangles = 0;
  let vertices = 0;
  for (const p of parts) {
    triangles += p.geometry.indices.length / 3;
    vertices += p.geometry.positions.length / 3;
  }

  const budget: ResolvedBudget = {
    triangles: spec.budget?.triangles ?? DEFAULT_BUDGET.triangles,
    bytes: spec.budget?.bytes ?? DEFAULT_BUDGET.bytes,
    parts: spec.budget?.parts ?? DEFAULT_BUDGET.parts,
    ...(spec.budget?.maxDimension !== undefined ? { maxDimension: spec.budget.maxDimension } : {}),
    ...(spec.budget?.textureBytes !== undefined ? { textureBytes: spec.budget.textureBytes } : {}),
    ...(spec.budget?.textureCount !== undefined ? { textureCount: spec.budget.textureCount } : {}),
  };

  const background = spec.background ?? "#0d1a26";
  parseColor(background, `${spec.name}.background`);

  const views = resolveViews(spec.views);

  return {
    name: spec.name,
    title: spec.title ?? spec.name,
    description: spec.description ?? "",
    units: spec.units ?? "meters",
    background,
    root,
    parts,
    materials,
    views,
    bounds: { min, max, size, center },
    stats: {
      triangles,
      vertices,
      parts: parts.length,
      nodes: nodeCount,
      materials: materials.length,
      drawCalls: parts.length,
    },
    budget,
    ...(rig ? { rig } : {}),
    ...(anchors.length > 0 ? { anchors } : {}),
    ...(animations.length > 0 ? { animations } : {}),
  };
}

function validateGeometryTransformations(parts: CompiledPart[]): void {
  for (const p of parts) {
    const m = p.worldMatrix;
    for (let i = 0; i < 16; i++) {
      if (!Number.isFinite(m[i])) throw new Error(`${p.path}: non-finite world transform`);
    }
  }
}

export function boundsDiagonal(bounds: Bounds): number {
  return vec3Dist(bounds.min, bounds.max);
}

