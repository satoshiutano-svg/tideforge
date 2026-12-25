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
  | "checker";
export const TEXTURE_KINDS: TextureKind[] = [
  "wood", "metal", "fabric", "stone", "brick", "concrete", "rust", "leather", "paint", "checker",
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
  const wx0 = ((x0 % px) + px) % px, wx1 = (wx0 + 1) % px;
  const wy0 = ((y0 % py) + py) % py, wy1 = (wy0 + 1) % py;
  const a = texHash(wx0, wy0, seed), b = texHash(wx1, wy0, seed);
  const c = texHash(wx0, wy1, seed), d = texHash(wx1, wy1, seed);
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

export interface PartNode {
  kind: "part";
  name: string;
  geometry: Geometry;
  material: MaterialRef;
  transform?: Transform;
}

export type SceneNode = GroupNode | PartNode;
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
export function part(name: string, geometry: Geometry, material: MaterialRef, transform: Transform = {}): PartNode {
  return { kind: "part", name: assertName(name, "part"), geometry, material, transform };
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
  };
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

export interface CompiledPart {
  name: string;
  path: string;
  geometry: Geometry;
  material: number;
  trs: TRS;
  localMatrix: Mat4;
  worldMatrix: Mat4;
  normalMatrix: number[];
}

export interface CompiledNode {
  kind: "group" | "part";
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
  let nodeCount = 0;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];

  function walk(node: SceneNode, parentWorld: Mat4, parentPath: string): CompiledNode {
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

    if (node.kind === "group") {
      if (!Array.isArray(node.children)) throw new Error(`${path}: group children must be an array`);
      const children = node.children.map((c) => walk(c, worldMatrix, path));
      return { kind: "group", name, trs, matrix, worldMatrix, children };
    }
    if (node.kind === "part") {
      validateGeometry(node.geometry, path);
      const matIndex = materialIndex(node.material, path);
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
      });
      return { kind: "part", name, trs, matrix, worldMatrix, children: [], partIndex };
    }
    throw new Error(`${path}: unknown node kind ${JSON.stringify((node as { kind?: unknown }).kind)}`);
  }

  // Root node carries the asset name and identity transform.
  names.add(spec.name);
  nodeCount = 1;
  const rootWorld = mat4Identity();
  const built = flattenChildren(spec.build());
  if (built.length === 0) throw new Error(`Asset "${spec.name}" build() returned no nodes`);
  const rootChildren = built.map((c) => walk(c, rootWorld, spec.name));
  const root: CompiledNode = {
    kind: "group",
    name: spec.name,
    trs: IDENTITY_TRS,
    matrix: mat4Identity(),
    worldMatrix: rootWorld,
    children: rootChildren,
  };
  if (parts.length === 0) throw new Error(`Asset "${spec.name}" contains no parts`);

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

