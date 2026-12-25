// Signed distance fields (SDF): primitives, smooth CSG blends, transforms and
// a deterministic surface-nets mesher. Pure code, zero dependencies: organic
// character forms (body, head, hands, boots, helmet shells) are sculpted as
// blended distance fields and baked to indexed triangle Geometry.
//
// Convention: negative = inside, positive = outside, distance in metres.
// All meshes are deterministic (no randomness, fixed evaluation order).

import type { Geometry } from "./geometry.ts";
import { buildGeometry } from "./mesh-ops.ts";
import { boxUv, composeMatrix, type TransformInput, type Vec3 } from "./core.ts";

/** Signed distance function: negative inside, positive outside. */
export type Sdf = (x: number, y: number, z: number) => number;

function assertVec3(v: unknown, name: string): Vec3 {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error(`${name} must be three finite numbers [x, y, z]`);
  }
  return [v[0], v[1], v[2]];
}

function assertPositive(v: unknown, name: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || !(v > 0)) throw new Error(`${name} must be a positive finite number`);
  return v;
}

function assertNonNegative(v: unknown, name: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new Error(`${name} must be a finite number >= 0`);
  return v;
}

/** Local orthonormal frame: translation + rotation columns (world-space axes of the local frame). */
interface LocalFrame {
  cx: number; cy: number; cz: number;
  // columns of the rotation matrix: local X, Y, Z expressed in world space
  xx: number; xy: number; xz: number;
  yx: number; yy: number; yz: number;
  zx: number; zy: number; zz: number;
}

function makeFrame(center: Vec3, rot?: Vec3): LocalFrame {
  const c = assertVec3(center, "sdf center");
  if (rot === undefined) {
    return { cx: c[0], cy: c[1], cz: c[2], xx: 1, xy: 0, xz: 0, yx: 0, yy: 1, yz: 0, zx: 0, zy: 0, zz: 1 };
  }
  const r = assertVec3(rot, "sdf rot");
  const m = composeMatrix({ rot: r });
  return {
    cx: c[0], cy: c[1], cz: c[2],
    xx: m[0], xy: m[1], xz: m[2],
    yx: m[4], yy: m[5], yz: m[6],
    zx: m[8], zy: m[9], zz: m[10],
  };
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Sphere centred at `center` with radius `radius`. */
export function sdSphere(center: Vec3, radius: number): Sdf {
  const c = assertVec3(center, "sdSphere center");
  const r = assertPositive(radius, "sdSphere radius");
  const [cx, cy, cz] = c;
  return (x, y, z) => { const dx = x - cx, dy = y - cy, dz = z - cz; return Math.sqrt(dx * dx + dy * dy + dz * dz) - r; };
}

/**
 * Ellipsoid centred at `center` with semi-axes `radii` (optional Euler `rot`).
 * Uses the standard first-order distance approximation (exact at the surface).
 */
export function sdEllipsoid(center: Vec3, radii: Vec3, rot?: Vec3): Sdf {
  const rr = assertVec3(radii, "sdEllipsoid radii");
  if (!(rr[0] > 0 && rr[1] > 0 && rr[2] > 0)) throw new Error("sdEllipsoid radii must be positive");
  const f = makeFrame(center, rot);
  const ix = 1 / (rr[0] * rr[0]), iy = 1 / (rr[1] * rr[1]), iz = 1 / (rr[2] * rr[2]);
  return (x, y, z) => {
    const dx = x - f.cx, dy = y - f.cy, dz = z - f.cz;
    const lx = dx * f.xx + dy * f.xy + dz * f.xz;
    const ly = dx * f.yx + dy * f.yy + dz * f.yz;
    const lz = dx * f.zx + dy * f.zy + dz * f.zz;
    const qx = lx * (1 / rr[0]), qy = ly * (1 / rr[1]), qz = lz * (1 / rr[2]);
    const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    const k1 = Math.sqrt(lx * ix * (lx * ix) + ly * iy * (ly * iy) + lz * iz * (lz * iz));
    if (k1 < 1e-9) return -Math.min(rr[0], rr[1], rr[2]);
    return (k0 * (k0 - 1)) / k1;
  };
}

/**
 * Round cone / tapered capsule from point `a` (radius `ra`) to `b` (radius `rb`).
 * Exact distance; a === b degenerates to a sphere. `rb` defaults to `ra`.
 */
export function sdCapsule(a: Vec3, b: Vec3, ra: number, rb?: number): Sdf {
  const pa0 = assertVec3(a, "sdCapsule a");
  const pb0 = assertVec3(b, "sdCapsule b");
  const r1 = assertPositive(ra, "sdCapsule ra");
  const r2 = rb === undefined ? r1 : assertPositive(rb, "sdCapsule rb");
  const ax = pa0[0], ay = pa0[1], az = pa0[2];
  const bax = pb0[0] - ax, bay = pb0[1] - ay, baz = pb0[2] - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  if (l2 < 1e-16 || Math.abs(r1 - r2) < 1e-9) {
    // Equal radii (or coincident points) reduce to an exact capsule.
    const r = Math.abs(r1 - r2) < 1e-9 ? r1 : Math.max(r1, r2);
    const il2 = l2 > 1e-16 ? 1 / l2 : 0;
    return (x, y, z) => {
      const px = x - ax, py = y - ay, pz = z - az;
      let h = l2 > 1e-16 ? (px * bax + py * bay + pz * baz) * il2 : 0;
      if (h < 0) h = 0; else if (h > 1) h = 1;
      const ex = px - bax * h, ey = py - bay * h, ez = pz - baz * h; return Math.sqrt(ex * ex + ey * ey + ez * ez) - r;
    };
  }
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const srr = rr < 0 ? -1 : rr > 0 ? 1 : 0;
  const k = srr * rr * rr;
  return (x, y, z) => {
    const px = x - ax, py = y - ay, pz = z - az;
    const yv = px * bax + py * bay + pz * baz;
    const zv = yv - l2;
    const xvx = px * l2 - bax * yv, xvy = py * l2 - bay * yv, xvz = pz * l2 - baz * yv;
    const x2 = xvx * xvx + xvy * xvy + xvz * xvz;
    const y2 = yv * yv * l2;
    const z2 = zv * zv * l2;
    const kk = k * x2;
    const sz = zv < 0 ? -1 : zv > 0 ? 1 : 0;
    const sy = yv < 0 ? -1 : yv > 0 ? 1 : 0;
    if (sz * a2 * z2 > kk) return Math.sqrt(x2 + z2) * il2 - r2;
    if (sy * a2 * y2 < kk) return Math.sqrt(x2 + y2) * il2 - r1;
    const inside = x2 * a2 * il2;
    return (Math.sqrt(inside > 0 ? inside : 0) + yv * rr) * il2 - r1;
  };
}

export interface SdBoxOptions {
  /** Edge/corner rounding radius in metres (default 0, sharp box). */
  round?: number;
  /** Euler rotation XYZ in radians. */
  rot?: Vec3;
}

/** Rounded box centred at `center` with half-extents `half`. */
export function sdBox(center: Vec3, half: Vec3, opts: SdBoxOptions = {}): Sdf {
  const h = assertVec3(half, "sdBox half");
  if (!(h[0] > 0 && h[1] > 0 && h[2] > 0)) throw new Error("sdBox half extents must be positive");
  const round = assertNonNegative(opts.round ?? 0, "sdBox round");
  const f = makeFrame(center, opts.rot);
  const bx = Math.max(0, h[0] - round), by = Math.max(0, h[1] - round), bz = Math.max(0, h[2] - round);
  return (x, y, z) => {
    const dx = x - f.cx, dy = y - f.cy, dz = z - f.cz;
    const lx = Math.abs(dx * f.xx + dy * f.xy + dz * f.xz) - bx;
    const ly = Math.abs(dx * f.yx + dy * f.yy + dz * f.yz) - by;
    const lz = Math.abs(dx * f.zx + dy * f.zy + dz * f.zz) - bz;
    const ox = lx > 0 ? lx : 0, oy = ly > 0 ? ly : 0, oz = lz > 0 ? lz : 0;
    const outside = Math.sqrt(ox * ox + oy * oy + oz * oz);
    const inside = Math.min(Math.max(lx, ly, lz), 0);
    return outside + inside - round;
  };
}

export interface SdCylinderOptions {
  /** Edge rounding radius in metres (default 0, sharp rims). */
  round?: number;
  /** Euler rotation XYZ in radians (cylinder axis is local +Y). */
  rot?: Vec3;
}

/** Capped cylinder centred at `center`, axis local +Y, half-height `halfHeight`. */
export function sdCylinder(center: Vec3, radius: number, halfHeight: number, opts: SdCylinderOptions = {}): Sdf {
  const rad = assertPositive(radius, "sdCylinder radius");
  const hh = assertPositive(halfHeight, "sdCylinder halfHeight");
  const round = assertNonNegative(opts.round ?? 0, "sdCylinder round");
  const f = makeFrame(center, opts.rot);
  const r = Math.max(0, rad - round), hy = Math.max(0, hh - round);
  return (x, y, z) => {
    const dx = x - f.cx, dy = y - f.cy, dz = z - f.cz;
    const lx = dx * f.xx + dy * f.xy + dz * f.xz;
    const ly = dx * f.yx + dy * f.yy + dz * f.yz;
    const lz = dx * f.zx + dy * f.zy + dz * f.zz;
    const qx = Math.sqrt(lx * lx + lz * lz) - r;
    const qy = Math.abs(ly) - hy;
    const ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0;
    return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - round;
  };
}

/** Torus centred at `center` around local +Y, major radius `major`, tube radius `minor`. */
export function sdTorus(center: Vec3, major: number, minor: number, rot?: Vec3): Sdf {
  const R = assertPositive(major, "sdTorus major");
  const r = assertPositive(minor, "sdTorus minor");
  const f = makeFrame(center, rot);
  return (x, y, z) => {
    const dx = x - f.cx, dy = y - f.cy, dz = z - f.cz;
    const lx = dx * f.xx + dy * f.xy + dz * f.xz;
    const ly = dx * f.yx + dy * f.yy + dz * f.yz;
    const lz = dx * f.zx + dy * f.zy + dz * f.zz;
    const qx = Math.sqrt(lx * lx + lz * lz) - R;
    return Math.hypot(qx, ly) - r;
  };
}

/** Half-space: negative on the side opposite `normal` from `point`. */
export function sdPlane(point: Vec3, normal: Vec3): Sdf {
  const p = assertVec3(point, "sdPlane point");
  const n = assertVec3(normal, "sdPlane normal");
  const nl = Math.hypot(n[0], n[1], n[2]);
  if (nl < 1e-12) throw new Error("sdPlane normal must be non-zero");
  const nx = n[0] / nl, ny = n[1] / nl, nz = n[2] / nl;
  return (x, y, z) => (x - p[0]) * nx + (y - p[1]) * ny + (z - p[2]) * nz;
}

// ---------------------------------------------------------------------------
// Operators and transforms
// ---------------------------------------------------------------------------

function assertSdf(fn: unknown, name: string): Sdf {
  if (typeof fn !== "function") throw new Error(`${name} must be an SDF function`);
  return fn as Sdf;
}

/** Plain union (min) of any number of SDFs. */
export function sdfUnion(...fns: Sdf[]): Sdf {
  if (fns.length === 0) throw new Error("sdfUnion needs at least one SDF");
  for (const f of fns) assertSdf(f, "sdfUnion argument");
  return (x, y, z) => {
    let d = fns[0](x, y, z);
    for (let i = 1; i < fns.length; i++) {
      const v = fns[i](x, y, z);
      if (v < d) d = v;
    }
    return d;
  };
}

/** Smooth minimum (polynomial) with blend radius `k`; k <= 0 falls back to a hard union. */
export function sdfSmoothUnion(a: Sdf, b: Sdf, k: number): Sdf {
  assertSdf(a, "sdfSmoothUnion a");
  assertSdf(b, "sdfSmoothUnion b");
  const kk = assertNonNegative(k, "sdfSmoothUnion k");
  if (kk < 1e-12) return (x, y, z) => Math.min(a(x, y, z), b(x, y, z));
  return (x, y, z) => {
    const da = a(x, y, z), db = b(x, y, z);
    const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (db - da)) / kk));
    return db + (da - db) * h - kk * h * (1 - h);
  };
}

function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(0, Math.min(1, 0.5 - (0.5 * (b - a)) / k));
  return b + (a - b) * h + k * h * (1 - h);
}

/** Smooth maximum with blend radius `k` (used for intersections). */
export function sdfSmoothIntersect(a: Sdf, b: Sdf, k: number): Sdf {
  assertSdf(a, "sdfSmoothIntersect a");
  assertSdf(b, "sdfSmoothIntersect b");
  const kk = assertNonNegative(k, "sdfSmoothIntersect k");
  if (kk < 1e-12) return (x, y, z) => Math.max(a(x, y, z), b(x, y, z));
  return (x, y, z) => smoothMax(a(x, y, z), b(x, y, z), kk);
}

/** Carve `b` out of `a` with a smooth seam of radius `k`. */
export function sdfSmoothSubtract(a: Sdf, b: Sdf, k: number): Sdf {
  assertSdf(a, "sdfSmoothSubtract a");
  assertSdf(b, "sdfSmoothSubtract b");
  const kk = assertNonNegative(k, "sdfSmoothSubtract k");
  if (kk < 1e-12) return (x, y, z) => Math.max(a(x, y, z), -b(x, y, z));
  return (x, y, z) => smoothMax(a(x, y, z), -b(x, y, z), kk);
}

/** Grow the shape outward by `offset` metres (negative shrinks it). */
export function sdfOffset(fn: Sdf, offset: number): Sdf {
  assertSdf(fn, "sdfOffset fn");
  if (typeof offset !== "number" || !Number.isFinite(offset)) throw new Error("sdfOffset offset must be finite");
  return (x, y, z) => fn(x, y, z) - offset;
}

/** Hollow shell of wall thickness `thickness` around the zero level of `fn`. */
export function sdfOnion(fn: Sdf, thickness: number): Sdf {
  assertSdf(fn, "sdfOnion fn");
  const t = assertPositive(thickness, "sdfOnion thickness");
  return (x, y, z) => Math.abs(fn(x, y, z)) - t / 2;
}

/** Mirror across the X = 0 plane (evaluates the original on |x|). */
export function sdfMirrorX(fn: Sdf): Sdf {
  assertSdf(fn, "sdfMirrorX fn");
  return (x, y, z) => fn(Math.abs(x), y, z);
}

/**
 * Displace the surface outward by `amount` (metres or a function of position).
 * Positive bulges outward, negative dents inward.
 */
export function sdfDisplace(fn: Sdf, amount: number | Sdf): Sdf {
  assertSdf(fn, "sdfDisplace fn");
  if (typeof amount === "number") {
    if (!Number.isFinite(amount)) throw new Error("sdfDisplace amount must be finite");
    return (x, y, z) => fn(x, y, z) - amount;
  }
  assertSdf(amount, "sdfDisplace amount");
  return (x, y, z) => fn(x, y, z) - amount(x, y, z);
}

/**
 * Place an SDF in space with a transform (translate / Euler rotate / scale).
 * Scale accepts a number or [x, y, z].
 */
export function sdfTransform(fn: Sdf, transform: TransformInput): Sdf {
  assertSdf(fn, "sdfTransform fn");
  const p = transform.pos ?? [0, 0, 0];
  const sRaw = transform.scale ?? 1;
  const s: Vec3 = typeof sRaw === "number" ? [sRaw, sRaw, sRaw] : [sRaw[0], sRaw[1], sRaw[2]];
  if (!s.every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) > 1e-12)) {
    throw new Error("sdfTransform scale must be non-zero finite numbers");
  }
  const m = composeMatrix({ rot: transform.rot ?? [0, 0, 0], quat: transform.quat });
  const px = assertVec3(p, "sdfTransform pos");
  const minS = Math.min(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2]));
  return (x, y, z) => {
    const dx = x - px[0], dy = y - px[1], dz = z - px[2];
    const lx = (dx * m[0] + dy * m[1] + dz * m[2]) / s[0];
    const ly = (dx * m[4] + dy * m[5] + dz * m[6]) / s[1];
    const lz = (dx * m[8] + dy * m[9] + dz * m[10]) / s[2];
    return fn(lx, ly, lz) * minS;
  };
}

// ---------------------------------------------------------------------------
// Surface-nets mesher
// ---------------------------------------------------------------------------

export interface SdfMeshOptions {
  /** Minimum corner of the sampling volume. */
  min: Vec3;
  /** Maximum corner of the sampling volume. */
  max: Vec3;
  /**
   * Grid detail: cells along the longest axis (scalar, integer >= 4) or an
   * explicit [nx, ny, nz] cell count per axis (each 2..256).
   */
  resolution?: number | [number, number, number];
  /** Iso level to mesh (default 0). */
  iso?: number;
  /** Project cell vertices onto the iso surface before computing normals (default true). */
  project?: boolean;
}

const MAX_GRID_CELLS = 3_000_000;

/**
 * Mesh an SDF into indexed, smooth-shaded Geometry using naive surface nets on
 * a regular grid. Deterministic; normals come from the SDF gradient at each
 * vertex; UVs use box projection in metres (1 UV unit = 1 m).
 */
export function sdfMesh(sdf: Sdf, opts: SdfMeshOptions): Geometry {
  assertSdf(sdf, "sdfMesh sdf");
  if (!opts || typeof opts !== "object") throw new Error("sdfMesh: options object with min/max is required");
  const mn = assertVec3(opts.min, "sdfMesh min");
  const mx = assertVec3(opts.max, "sdfMesh max");
  for (let i = 0; i < 3; i++) if (!(mx[i] > mn[i])) throw new Error("sdfMesh: max must be greater than min on every axis");
  const iso = opts.iso ?? 0;
  if (typeof iso !== "number" || !Number.isFinite(iso)) throw new Error("sdfMesh iso must be finite");
  const size: Vec3 = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
  const maxDim = Math.max(size[0], size[1], size[2]);
  let nx: number, ny: number, nz: number;
  const res = opts.resolution ?? 48;
  if (typeof res === "number") {
    if (!Number.isFinite(res) || res < 4) throw new Error("sdfMesh resolution must be >= 4");
    const cell = maxDim / Math.min(256, Math.floor(res));
    nx = Math.max(2, Math.ceil(size[0] / cell));
    ny = Math.max(2, Math.ceil(size[1] / cell));
    nz = Math.max(2, Math.ceil(size[2] / cell));
  } else {
    if (!Array.isArray(res) || res.length !== 3) throw new Error("sdfMesh resolution must be a number or [nx, ny, nz]");
    for (const n of res) {
      if (!Number.isInteger(n) || n < 2 || n > 256) throw new Error("sdfMesh resolution components must be integers between 2 and 256");
    }
    nx = res[0]; ny = res[1]; nz = res[2];
  }
  if (nx > 256 || ny > 256 || nz > 256) throw new Error("sdfMesh: grid too large (increase cell size / lower resolution)");
  if ((nx + 1) * (ny + 1) * (nz + 1) > MAX_GRID_CELLS) throw new Error("sdfMesh: sampling grid exceeds safety limit");
  const dx = size[0] / nx, dy = size[1] / ny, dz = size[2] / nz;
  const gx = nx + 1, gy = ny + 1, gz = nz + 1;

  // Sample the field at grid corners (iso-adjusted so inside is < 0).
  const grid = new Float32Array(gx * gy * gz);
  let idx = 0;
  for (let k = 0; k < gz; k++) {
    const z = mn[2] + k * dz;
    for (let j = 0; j < gy; j++) {
      const y = mn[1] + j * dy;
      for (let i = 0; i < gx; i++) {
        grid[idx++] = sdf(mn[0] + i * dx, y, z) - iso;
      }
    }
  }

  // Pass 1: one vertex per surface-crossing cell (average of edge crossings).
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const vertsX: number[] = [];
  const vertsY: number[] = [];
  const vertsZ: number[] = [];
  const cornerDx = [0, 1, 0, 1, 0, 1, 0, 1];
  const cornerDy = [0, 0, 1, 1, 0, 0, 1, 1];
  const cornerDz = [0, 0, 0, 0, 1, 1, 1, 1];
  const edgeA = [0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3];
  const edgeB = [1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7];
  const vals = new Float64Array(8);
  const project = opts.project !== false;
  const h = 0.5 * Math.min(dx, dy, dz);
  const tk = h * 0.5773502691896258;

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let lo = Infinity, hi = -Infinity;
        for (let c = 0; c < 8; c++) {
          const v = grid[((k + cornerDz[c]) * gy + (j + cornerDy[c])) * gx + (i + cornerDx[c])];
          vals[c] = v;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        if (!(lo < 0 && hi >= 0)) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (let e = 0; e < 12; e++) {
          const a = edgeA[e], b = edgeB[e];
          const va = vals[a], vb = vals[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          sx += cornerDx[a] + (cornerDx[b] - cornerDx[a]) * t;
          sy += cornerDy[a] + (cornerDy[b] - cornerDy[a]) * t;
          sz += cornerDz[a] + (cornerDz[b] - cornerDz[a]) * t;
          n++;
        }
        if (n === 0) continue;
        let px = mn[0] + (i + sx / n) * dx;
        let py = mn[1] + (j + sy / n) * dy;
        let pz = mn[2] + (k + sz / n) * dz;
        if (project) {
          // One Newton step toward the iso surface using a 4-tap tetrahedron gradient.
          const f = sdf(px, py, pz) - iso;
          const f1 = sdf(px + tk, py - tk, pz - tk);
          const f2 = sdf(px - tk, py - tk, pz + tk);
          const f3 = sdf(px - tk, py + tk, pz - tk);
          const f4 = sdf(px + tk, py + tk, pz + tk);
          const gx0 = f1 - f2 - f3 + f4;
          const gy0 = -f1 - f2 + f3 + f4;
          const gz0 = -f1 + f2 - f3 + f4;
          const gl = Math.sqrt(gx0 * gx0 + gy0 * gy0 + gz0 * gz0);
          if (gl > 1e-18 && Math.abs(f) > 1e-9) {
            const step = Math.max(-1, Math.min(1, f)) / gl;
            const sx0 = px - gx0 * step, sy0 = py - gy0 * step, sz0 = pz - gz0 * step;
            // Reject wild projections outside the local cell neighbourhood.
            if (Math.abs(sx0 - px) <= dx && Math.abs(sy0 - py) <= dy && Math.abs(sz0 - pz) <= dz) {
              px = sx0; py = sy0; pz = sz0;
            }
          }
        }
        cellVert[(k * ny + j) * nx + i] = vertsX.length;
        vertsX.push(px); vertsY.push(py); vertsZ.push(pz);
      }
    }
  }
  const vCount = vertsX.length;
  if (vCount === 0) throw new Error("sdfMesh: no surface crosses the iso level inside bounds (widen bounds or raise resolution)");

  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  for (let v = 0; v < vCount; v++) {
    const px = vertsX[v], py = vertsY[v], pz = vertsZ[v];
    positions[v * 3] = px; positions[v * 3 + 1] = py; positions[v * 3 + 2] = pz;
    const f1 = sdf(px + tk, py - tk, pz - tk);
    const f2 = sdf(px - tk, py - tk, pz + tk);
    const f3 = sdf(px - tk, py + tk, pz - tk);
    const f4 = sdf(px + tk, py + tk, pz + tk);
    let gx0 = f1 - f2 - f3 + f4;
    let gy0 = -f1 - f2 + f3 + f4;
    let gz0 = -f1 + f2 - f3 + f4;
    const gl = Math.sqrt(gx0 * gx0 + gy0 * gy0 + gz0 * gz0);
    if (gl > 1e-14) { gx0 /= gl; gy0 /= gl; gz0 /= gl; } else { gx0 = 0; gy0 = 1; gz0 = 0; }
    normals[v * 3] = gx0; normals[v * 3 + 1] = gy0; normals[v * 3 + 2] = gz0;
  }

  // Pass 2: one quad per sign-changing grid edge, joining the 4 adjacent cells.
  const indices: number[] = [];
  const emitQuad = (a: number, b: number, c: number, d: number, forward: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const ax = vertsX[a], ay = vertsY[a], az = vertsZ[a];
    const bx = vertsX[b], by = vertsY[b], bz = vertsZ[b];
    const cx = vertsX[c], cy = vertsY[c], cz = vertsZ[c];
    const dx0 = vertsX[d], dy0 = vertsY[d], dz0 = vertsZ[d];
    const d02 = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy) + (az - cz) * (az - cz);
    const d13 = (bx - dx0) * (bx - dx0) + (by - dy0) * (by - dy0) + (bz - dz0) * (bz - dz0);
    if (d02 <= d13) {
      if (forward) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    } else {
      if (forward) indices.push(a, b, d, b, c, d);
      else indices.push(a, d, b, b, d, c);
    }
  };
  const cellAt = (ci: number, cj: number, ck: number): number => cellVert[(ck * ny + cj) * nx + ci];

  // X edges
  for (let k = 1; k < nz; k++) {
    for (let j = 1; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v0 = grid[(k * gy + j) * gx + i];
        const v1 = grid[(k * gy + j) * gx + i + 1];
        if ((v0 < 0) === (v1 < 0)) continue;
        emitQuad(cellAt(i, j, k), cellAt(i, j - 1, k), cellAt(i, j - 1, k - 1), cellAt(i, j, k - 1), v0 < 0);
      }
    }
  }
  // Y edges
  for (let k = 1; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 1; i < nx; i++) {
        const v0 = grid[(k * gy + j) * gx + i];
        const v1 = grid[(k * gy + j + 1) * gx + i];
        if ((v0 < 0) === (v1 < 0)) continue;
        emitQuad(cellAt(i, j, k), cellAt(i - 1, j, k), cellAt(i - 1, j, k - 1), cellAt(i, j, k - 1), !(v0 < 0));
      }
    }
  }
  // Z edges
  for (let k = 0; k < nz; k++) {
    for (let j = 1; j < ny; j++) {
      for (let i = 1; i < nx; i++) {
        const v0 = grid[(k * gy + j) * gx + i];
        const v1 = grid[((k + 1) * gy + j) * gx + i];
        if ((v0 < 0) === (v1 < 0)) continue;
        emitQuad(cellAt(i, j, k), cellAt(i, j - 1, k), cellAt(i - 1, j - 1, k), cellAt(i - 1, j, k), !(v0 < 0));
      }
    }
  }
  if (indices.length === 0) throw new Error("sdfMesh: degenerate field produced no triangles");

  // Box-projected UVs in metres (matches the engine's 1 UV = 1 m convention).
  const uv = new Float32Array(vCount * 2);
  for (let v = 0; v < vCount; v++) {
    const n = boxUv(
      positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2],
      normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2], 1,
    );
    uv[v * 2] = n[0]; uv[v * 2 + 1] = n[1];
  }
  return buildGeometry({ positions, normals, indices, uv }, true);
}
