// Lane A Wave 1 — deterministic geometry deformers (bend, twist, taper, shear).
// Positions are deformed and normals are transformed by the inverse-transpose
// Jacobian of the deformation at each vertex. Inputs are never mutated.

import type { Geometry } from "./geometry.ts";
import { ensureGeometryUv } from "./geometry.ts";
import { buildGeometry, copyGeometry, emptyGeometry, type GeometryAxis } from "./mesh-ops.ts";

interface AxisLayout {
  ai: number;
  bi: number;
  ci: number;
}

// Cyclic right-handed local frame: (a, b, c) = (x,y,z) | (y,z,x) | (z,x,y).
function axisLayout(axis: string, label: string): AxisLayout {
  if (axis === "x") return { ai: 0, bi: 1, ci: 2 };
  if (axis === "y") return { ai: 1, bi: 2, ci: 0 };
  if (axis === "z") return { ai: 2, bi: 0, ci: 1 };
  throw new Error(`${label}: axis must be "x", "y" or "z"`);
}

interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

function geometryBounds(g: Geometry): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const P = g.positions;
  for (let i = 0; i < P.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = P[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/**
 * Transform a local-space normal by (J^-1)^T where J has columns c0,c1,c2.
 * Since only the direction matters, cofactor vectors are accumulated and
 * negated when det(J) < 0, then normalized.
 */
function transformNormalLocal(
  nx: number, ny: number, nz: number,
  c0: [number, number, number],
  c1: [number, number, number],
  c2: [number, number, number],
  fallback: [number, number, number],
): [number, number, number] {
  // cross(c1,c2), cross(c2,c0), cross(c0,c1)
  const ax = c1[1] * c2[2] - c1[2] * c2[1];
  const ay = c1[2] * c2[0] - c1[0] * c2[2];
  const az = c1[0] * c2[1] - c1[1] * c2[0];
  const bx = c2[1] * c0[2] - c2[2] * c0[1];
  const by = c2[2] * c0[0] - c2[0] * c0[2];
  const bz = c2[0] * c0[1] - c2[1] * c0[0];
  const cx = c0[1] * c1[2] - c0[2] * c1[1];
  const cy = c0[2] * c1[0] - c0[0] * c1[2];
  const cz = c0[0] * c1[1] - c0[1] * c1[0];
  const det = c0[0] * ax + c0[1] * ay + c0[2] * az;
  let vx = nx * ax + ny * bx + nz * cx;
  let vy = nx * ay + ny * by + nz * cy;
  let vz = nx * az + ny * bz + nz * cz;
  if (det < 0) { vx = -vx; vy = -vy; vz = -vz; }
  const l = Math.hypot(vx, vy, vz);
  if (!(l > 1e-9) || Math.abs(det) < 1e-12) return fallback;
  return [vx / l, vy / l, vz / l];
}

type VertexMap = (
  x: number, y: number, z: number,
  nx: number, ny: number, nz: number,
  outP: number[], outN: number[],
) => void;

function applyDeform(g: Geometry, mapVertex: VertexMap): Geometry {
  const vCount = g.positions.length / 3;
  if (vCount === 0 || g.indices.length === 0) return emptyGeometry();
  const uv = ensureGeometryUv(g);
  const P = g.positions, N = g.normals, I = g.indices;
  const outP = new Float32Array(g.positions.length);
  const outN = new Float32Array(g.positions.length);
  const tmpP: number[] = [0, 0, 0];
  const tmpN: number[] = [0, 0, 0];
  for (let v = 0; v < vCount; v++) {
    mapVertex(
      P[v * 3], P[v * 3 + 1], P[v * 3 + 2],
      N[v * 3], N[v * 3 + 1], N[v * 3 + 2],
      tmpP, tmpN,
    );
    outP[v * 3] = tmpP[0];
    outP[v * 3 + 1] = tmpP[1];
    outP[v * 3 + 2] = tmpP[2];
    outN[v * 3] = tmpN[0];
    outN[v * 3 + 1] = tmpN[1];
    outN[v * 3 + 2] = tmpN[2];
  }
  const indices = new Uint32Array(I);
  return buildGeometry({ positions: outP, normals: outN, indices, uv }, true);
}

// ---------------------------------------------------------------------------
// Bend
// ---------------------------------------------------------------------------

export interface BendOptions {
  /** Length/axis along which the geometry is bent (default "y"). */
  axis?: GeometryAxis;
  /** Total bend angle in radians over the extent along `axis` (positive curves toward the next cyclic axis). */
  angle: number;
}

/**
 * Bend geometry into a circular arc of total `angle` radians over its extent
 * along `axis`. The bend plane is spanned by `axis` and the next cyclic axis
 * (`x`→`y`, `y`→`z`, `z`→`x`); the neutral layer sits at the bounding-box
 * centre of the perpendicular cross-section. Positive angle curves toward the
 * next cyclic axis. Thickness beyond the bend radius self-intersects.
 */
export function bendGeometry(g: Geometry, opts: BendOptions): Geometry {
  if (!opts || typeof opts !== "object") throw new Error("bendGeometry: expected options { angle, axis? }");
  const { ai, bi, ci } = axisLayout(opts.axis ?? "y", "bendGeometry");
  const angle = opts.angle;
  if (typeof angle !== "number" || !Number.isFinite(angle)) {
    throw new Error("bendGeometry: angle must be a finite number (radians)");
  }
  if (Math.abs(angle) < 1e-12 || g.positions.length === 0) return copyGeometry(g);
  const b = geometryBounds(g);
  const minA = b.min[ai], maxA = b.max[ai];
  const L = maxA - minA;
  if (!(L > 1e-9)) return copyGeometry(g);
  const bCenter = (b.min[bi] + b.max[bi]) / 2;
  const R = L / angle;
  const k = angle / L;
  return applyDeform(g, (x, y, z, nx, ny, nz, outP, outN) => {
    const pw = [x, y, z];
    const nw = [nx, ny, nz];
    const a = pw[ai], bb = pw[bi], c = pw[ci];
    const l = bb - bCenter;
    const theta = k * (a - minA);
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    const aOut = minA + (R - l) * sinT;
    const bOut = bCenter + R * (1 - cosT) + l * cosT;
    outP[ai] = aOut;
    outP[bi] = bOut;
    outP[ci] = c;
    const scale = 1 - l / R;
    const c0: [number, number, number] = [scale * cosT, scale * sinT, 0];
    const c1: [number, number, number] = [-sinT, cosT, 0];
    const c2: [number, number, number] = [0, 0, 1];
    const fallback: [number, number, number] = [nw[ai], nw[bi], nw[ci]];
    const nOut = transformNormalLocal(nw[ai], nw[bi], nw[ci], c0, c1, c2, fallback);
    outN[ai] = nOut[0];
    outN[bi] = nOut[1];
    outN[ci] = nOut[2];
  });
}

// ---------------------------------------------------------------------------
// Twist
// ---------------------------------------------------------------------------

export interface TwistOptions {
  /** Axis of rotation (default "y"). */
  axis?: GeometryAxis;
  /** Total twist in radians from the min end to the max end along `axis`. */
  angle: number;
}

/**
 * Twist geometry around `axis` by `angle` radians in total, interpolated
 * linearly along the extent of the geometry. Rotation is centred on the
 * bounding-box centre of the perpendicular cross-section.
 */
export function twistGeometry(g: Geometry, opts: TwistOptions): Geometry {
  if (!opts || typeof opts !== "object") throw new Error("twistGeometry: expected options { angle, axis? }");
  const { ai, bi, ci } = axisLayout(opts.axis ?? "y", "twistGeometry");
  const angle = opts.angle;
  if (typeof angle !== "number" || !Number.isFinite(angle)) {
    throw new Error("twistGeometry: angle must be a finite number (radians)");
  }
  if (Math.abs(angle) < 1e-12 || g.positions.length === 0) return copyGeometry(g);
  const b = geometryBounds(g);
  const minA = b.min[ai], maxA = b.max[ai];
  const L = maxA - minA;
  if (!(L > 1e-9)) return copyGeometry(g);
  const bCenter = (b.min[bi] + b.max[bi]) / 2;
  const cCenter = (b.min[ci] + b.max[ci]) / 2;
  const k = angle / L;
  return applyDeform(g, (x, y, z, nx, ny, nz, outP, outN) => {
    const pw = [x, y, z];
    const nw = [nx, ny, nz];
    const a = pw[ai];
    const db = pw[bi] - bCenter;
    const dc = pw[ci] - cCenter;
    const theta = k * (a - minA);
    const sinT = Math.sin(theta), cosT = Math.cos(theta);
    const br = db * cosT - dc * sinT;
    const cr = db * sinT + dc * cosT;
    outP[ai] = a;
    outP[bi] = bCenter + br;
    outP[ci] = cCenter + cr;
    const c0: [number, number, number] = [1, -k * cr, k * br];
    const c1: [number, number, number] = [0, cosT, sinT];
    const c2: [number, number, number] = [0, -sinT, cosT];
    const fallback: [number, number, number] = [nw[ai], nw[bi], nw[ci]];
    const nOut = transformNormalLocal(nw[ai], nw[bi], nw[ci], c0, c1, c2, fallback);
    outN[ai] = nOut[0];
    outN[bi] = nOut[1];
    outN[ci] = nOut[2];
  });
}

// ---------------------------------------------------------------------------
// Taper
// ---------------------------------------------------------------------------

export interface TaperOptions {
  /** Axis along which the taper progresses (default "y"). */
  axis?: GeometryAxis;
  /** Cross-section scale factor at the max end (1 = unchanged, 0.5 = half size, 0 = point; >= 0). */
  amount: number;
}

/**
 * Linearly taper the cross-section perpendicular to `axis`: scale is 1 at the
 * min end and `amount` at the max end, centred on the bounding-box centre of
 * the perpendicular cross-section. `amount = 0` collapses the far end to a
 * point (degenerate triangles are dropped).
 */
export function taperGeometry(g: Geometry, opts: TaperOptions): Geometry {
  if (!opts || typeof opts !== "object") throw new Error("taperGeometry: expected options { amount, axis? }");
  const { ai, bi, ci } = axisLayout(opts.axis ?? "y", "taperGeometry");
  const amount = opts.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    throw new Error("taperGeometry: amount must be a finite number >= 0");
  }
  if (amount === 1 || g.positions.length === 0) return copyGeometry(g);
  const b = geometryBounds(g);
  const minA = b.min[ai], maxA = b.max[ai];
  const L = maxA - minA;
  if (!(L > 1e-9)) return copyGeometry(g);
  const bCenter = (b.min[bi] + b.max[bi]) / 2;
  const cCenter = (b.min[ci] + b.max[ci]) / 2;
  const q = (amount - 1) / L;
  return applyDeform(g, (x, y, z, nx, ny, nz, outP, outN) => {
    const pw = [x, y, z];
    const nw = [nx, ny, nz];
    const a = pw[ai];
    const db = pw[bi] - bCenter;
    const dc = pw[ci] - cCenter;
    const f = 1 + q * (a - minA);
    outP[ai] = a;
    outP[bi] = bCenter + db * f;
    outP[ci] = cCenter + dc * f;
    const c0: [number, number, number] = [1, db * q, dc * q];
    const c1: [number, number, number] = [0, f, 0];
    const c2: [number, number, number] = [0, 0, f];
    const fallback: [number, number, number] = [nw[ai], nw[bi], nw[ci]];
    const nOut = transformNormalLocal(nw[ai], nw[bi], nw[ci], c0, c1, c2, fallback);
    outN[ai] = nOut[0];
    outN[bi] = nOut[1];
    outN[ci] = nOut[2];
  });
}

// ---------------------------------------------------------------------------
// Shear
// ---------------------------------------------------------------------------

export interface ShearOptions {
  /** Shear axis (default "y"): positions shear along this axis. */
  axis?: GeometryAxis;
  /** Shear factor = tan(shear angle); a unit step along the next cyclic axis shifts by `amount` along `axis`. */
  amount: number;
}

/**
 * Shear along `axis` as a linear function of the next cyclic axis
 * (`x`→`y`, `y`→`z`, `z`→`x`), centred on the bounding-box centre of that
 * second axis. `amount` is tan(shear angle); 0 = identity.
 */
export function shearGeometry(g: Geometry, opts: ShearOptions): Geometry {
  if (!opts || typeof opts !== "object") throw new Error("shearGeometry: expected options { amount, axis? }");
  const { ai, bi, ci } = axisLayout(opts.axis ?? "y", "shearGeometry");
  const amount = opts.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new Error("shearGeometry: amount must be a finite number");
  }
  if (Math.abs(amount) < 1e-12 || g.positions.length === 0) return copyGeometry(g);
  const b = geometryBounds(g);
  const bCenter = (b.min[bi] + b.max[bi]) / 2;
  return applyDeform(g, (x, y, z, nx, ny, nz, outP, outN) => {
    const pw = [x, y, z];
    const nw = [nx, ny, nz];
    const a = pw[ai], bb = pw[bi], c = pw[ci];
    outP[ai] = a + amount * (bb - bCenter);
    outP[bi] = bb;
    outP[ci] = c;
    const c0: [number, number, number] = [1, 0, 0];
    const c1: [number, number, number] = [amount, 1, 0];
    const c2: [number, number, number] = [0, 0, 1];
    const fallback: [number, number, number] = [nw[ai], nw[bi], nw[ci]];
    const nOut = transformNormalLocal(nw[ai], nw[bi], nw[ci], c0, c1, c2, fallback);
    outN[ai] = nOut[0];
    outN[bi] = nOut[1];
    outN[ci] = nOut[2];
  });
}
