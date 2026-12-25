// Procedural geometry helpers. Every builder returns indexed triangle geometry
// with positions, unit normals and uint32 indices. Right-handed, Y up, metres.

import {
  TAU,
  type TransformInput,
  type Vec3,
  normalize,
  cross,
  sub,
  scale,
  length,
  dot,
  composeMatrix,
  normalMatrix,
  transformPoint,
  applyNormalMatrix,
  boxUv,
} from "./core.ts";

export interface Geometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Authored UVs: 2 floats per vertex. Convention: 1 UV unit = 1 metre. */
  uv?: Float32Array;
  /** Optional MikkTSpace-style tangents: 4 floats per vertex (xyz + handedness w). */
  tangents?: Float32Array;
}

export function vertexCount(g: Geometry): number {
  return g.positions.length / 3;
}

export function triangleCount(g: Geometry): number {
  return g.indices.length / 3;
}

/** Fill missing UVs with planar box projection from position/normal (1 UV = 1 m). */
export function ensureGeometryUv(g: Geometry): Float32Array {
  const vCount = g.positions.length / 3;
  if (g.uv && g.uv.length === vCount * 2) return g.uv;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const p = boxUv(
      g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2],
      g.normals[i * 3], g.normals[i * 3 + 1], g.normals[i * 3 + 2],
      1,
    );
    uv[i * 2] = p[0];
    uv[i * 2 + 1] = p[1];
  }
  return uv;
}

/**
 * Deterministic MikkTSpace-style tangents from positions, normals, UVs and indices.
 * Returns 4 floats per vertex: unit tangent xyz + handedness w so that the
 * bitangent equals cross(normal, tangent.xyz) * w (glTF convention).
 */
export function computeTangents(g: Geometry): Float32Array {
  const P = g.positions, N = g.normals, idx = g.indices;
  const vCount = P.length / 3;
  const uv = g.uv && g.uv.length === vCount * 2 ? g.uv : ensureGeometryUv(g);
  const tanAcc = new Float64Array(vCount * 3);
  const bitAcc = new Float64Array(vCount * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
    const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
    const e1x = P[ib * 3] - ax, e1y = P[ib * 3 + 1] - ay, e1z = P[ib * 3 + 2] - az;
    const e2x = P[ic * 3] - ax, e2y = P[ic * 3 + 1] - ay, e2z = P[ic * 3 + 2] - az;
    const du1 = uv[ib * 2] - uv[ia * 2], dv1 = uv[ib * 2 + 1] - uv[ia * 2 + 1];
    const du2 = uv[ic * 2] - uv[ia * 2], dv2 = uv[ic * 2 + 1] - uv[ia * 2 + 1];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const r = 1 / det;
    const tx = (e1x * dv2 - e2x * dv1) * r;
    const ty = (e1y * dv2 - e2y * dv1) * r;
    const tz = (e1z * dv2 - e2z * dv1) * r;
    const bx = (e2x * du1 - e1x * du2) * r;
    const by = (e2y * du1 - e1y * du2) * r;
    const bz = (e2z * du1 - e1z * du2) * r;
    for (const v of [ia, ib, ic]) {
      tanAcc[v * 3] += tx; tanAcc[v * 3 + 1] += ty; tanAcc[v * 3 + 2] += tz;
      bitAcc[v * 3] += bx; bitAcc[v * 3 + 1] += by; bitAcc[v * 3 + 2] += bz;
    }
  }
  const out = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    let nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-9) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 1; nz = 0; }
    let tx = tanAcc[i * 3], ty = tanAcc[i * 3 + 1], tz = tanAcc[i * 3 + 2];
    const ndt = nx * tx + ny * ty + nz * tz;
    tx -= nx * ndt; ty -= ny * ndt; tz -= nz * ndt;
    let tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-9) {
      // Degenerate UV triangle: pick any stable tangent perpendicular to the normal.
      if (Math.abs(ny) < 0.9) { tx = ny * 0 - nz * 1; ty = nz * 0 - nx * 0; tz = nx * 1 - ny * 0; }
      else { tx = ny * 0 - nz * 0; ty = nz * 1 - nx * 0; tz = nx * 0 - ny * 1; }
      // cross(n, [0,1,0]) or cross(n, [1,0,0])
      if (Math.abs(ny) < 0.9) { tx = -nz; ty = 0; tz = nx; }
      else { tx = 0; ty = nz; tz = -ny; }
      tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-9) { tx = 1; ty = 0; tz = 0; tl = 1; }
    }
    tx /= tl; ty /= tl; tz /= tl;
    const bx = bitAcc[i * 3], by = bitAcc[i * 3 + 1], bz = bitAcc[i * 3 + 2];
    // glTF normal maps use OpenGL +Y-up convention, so the reconstructed
    // bitangent cross(n, t) * w points toward -v (up in the image); accumulated
    // bitangents point along +v.
    const cx = ny * tz - nz * ty, cy = nz * tx - nx * tz, cz = nx * ty - ny * tx;
    const w = cx * bx + cy * by + cz * bz < 0 ? 1 : -1;
    out[i * 4] = tx;
    out[i * 4 + 1] = ty;
    out[i * 4 + 2] = tz;
    out[i * 4 + 3] = w;
  }
  return out;
}

function cloneWithUv(g: Geometry, uv: Float32Array): Geometry {
  return {
    positions: new Float32Array(g.positions),
    normals: new Float32Array(g.normals),
    indices: new Uint32Array(g.indices),
    uv,
  };
}

export interface UvTransformOptions {
  /** Scalar or [u, v] scale. Default 1. */
  scale?: number | [number, number];
  /** UV offset. Default [0, 0]. */
  offset?: [number, number];
  /** Rotation in radians. Default 0. */
  rotation?: number;
}

/** Transform existing UVs (or fallback box UVs) with scale, rotation and offset. */
export function uvTransform(g: Geometry, opts: UvTransformOptions = {}): Geometry {
  const src = ensureGeometryUv(g);
  const sc = typeof opts.scale === "number" ? [opts.scale, opts.scale] as [number, number] : opts.scale ?? [1, 1];
  const off = opts.offset ?? [0, 0];
  const rot = opts.rotation ?? 0;
  const c = Math.cos(rot), s = Math.sin(rot);
  const uv = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 2) {
    const u = src[i] * sc[0], v = src[i + 1] * sc[1];
    uv[i] = u * c - v * s + off[0];
    uv[i + 1] = u * s + v * c + off[1];
  }
  return cloneWithUv(g, uv);
}

export interface UvBoxOptions {
  scale?: number;
  offset?: [number, number];
}

/** Box-project UVs per vertex from position/normal (dominant normal axis). */
export function uvBox(g: Geometry, opts: UvBoxOptions = {}): Geometry {
  const sc = opts.scale ?? 1;
  const off = opts.offset ?? [0, 0];
  const vCount = g.positions.length / 3;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const p = boxUv(
      g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2],
      g.normals[i * 3], g.normals[i * 3 + 1], g.normals[i * 3 + 2], 1,
    );
    uv[i * 2] = p[0] * sc + off[0];
    uv[i * 2 + 1] = p[1] * sc + off[1];
  }
  return cloneWithUv(g, uv);
}

export interface UvPlanarOptions {
  axis?: "x" | "y" | "z";
  scale?: number;
  offset?: [number, number];
}

/** Planar-project UVs along one axis (default z -> x,y plane). */
export function uvPlanar(g: Geometry, opts: UvPlanarOptions = {}): Geometry {
  const axis = opts.axis ?? "z";
  const sc = opts.scale ?? 1;
  const off = opts.offset ?? [0, 0];
  const vCount = g.positions.length / 3;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const x = g.positions[i * 3], y = g.positions[i * 3 + 1], z = g.positions[i * 3 + 2];
    let u: number, v: number;
    if (axis === "x") { u = z; v = y; }
    else if (axis === "y") { u = x; v = z; }
    else { u = x; v = y; }
    uv[i * 2] = u * sc + off[0];
    uv[i * 2 + 1] = v * sc + off[1];
  }
  return cloneWithUv(g, uv);
}

export interface UvCylindricalOptions {
  axis?: "x" | "y" | "z";
  scale?: number;
  offset?: [number, number];
}

/** Cylindrical projection: u wraps once around the axis (0..1), v runs in metres along it. */
export function uvCylindrical(g: Geometry, opts: UvCylindricalOptions = {}): Geometry {
  const axis = opts.axis ?? "y";
  const sc = opts.scale ?? 1;
  const off = opts.offset ?? [0, 0];
  const vCount = g.positions.length / 3;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const a = g.positions[i * 3], b = g.positions[i * 3 + 1], c = g.positions[i * 3 + 2];
    let around: number, along: number;
    if (axis === "x") { around = Math.atan2(c, b); along = a; }
    else if (axis === "z") { around = Math.atan2(b, a); along = c; }
    else { around = Math.atan2(c, a); along = b; }
    uv[i * 2] = (around / TAU + 0.5) * sc + off[0];
    uv[i * 2 + 1] = along * sc + off[1];
  }
  return cloneWithUv(g, uv);
}

export interface UvSphericalOptions {
  scale?: number;
  offset?: [number, number];
}

/** Spherical projection around +Y: u longitude 0..1, v latitude 0..1. */
export function uvSpherical(g: Geometry, opts: UvSphericalOptions = {}): Geometry {
  const sc = opts.scale ?? 1;
  const off = opts.offset ?? [0, 0];
  const vCount = g.positions.length / 3;
  const uv = new Float32Array(vCount * 2);
  for (let i = 0; i < vCount; i++) {
    const x = g.positions[i * 3], y = g.positions[i * 3 + 1], z = g.positions[i * 3 + 2];
    const r = Math.hypot(x, y, z) || 1;
    const phi = Math.atan2(z, x);
    const theta = Math.acos(Math.max(-1, Math.min(1, y / r)));
    uv[i * 2] = (phi / TAU + 0.5) * sc + off[0];
    uv[i * 2 + 1] = (theta / Math.PI) * sc + off[1];
  }
  return cloneWithUv(g, uv);
}

export function mergeGeometries(parts: Geometry[]): Geometry {
  let vCount = 0;
  let iCount = 0;
  for (const p of parts) {
    vCount += p.positions.length / 3;
    iCount += p.indices.length;
  }
  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const indices = new Uint32Array(iCount);
  let allTangents = parts.length > 0;
  for (const p of parts) {
    if (!p.tangents || p.tangents.length !== (p.positions.length / 3) * 4) allTangents = false;
  }
  const tangents = allTangents ? new Float32Array(vCount * 4) : undefined;
  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    const pCount = p.positions.length / 3;
    positions.set(p.positions, vOff * 3);
    normals.set(p.normals, vOff * 3);
    if (p.uv && p.uv.length === pCount * 2) {
      uv.set(p.uv, vOff * 2);
    } else {
      for (let i = 0; i < pCount; i++) {
        const b = boxUv(
          p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2],
          p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2], 1,
        );
        uv[(vOff + i) * 2] = b[0];
        uv[(vOff + i) * 2 + 1] = b[1];
      }
    }
    if (tangents && p.tangents) tangents.set(p.tangents, vOff * 4);
    for (let i = 0; i < p.indices.length; i++) indices[iOff + i] = p.indices[i] + vOff;
    vOff += pCount;
    iOff += p.indices.length;
  }
  return tangents ? { positions, normals, indices, uv, tangents } : { positions, normals, indices, uv };
}

function pushTri(
  indices: number[],
  positions: ArrayLike<number>,
  a: number,
  b: number,
  c: number,
  eps = 1e-14,
): void {
  const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
  const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2];
  const cx = positions[c * 3], cy = positions[c * 3 + 1], cz = positions[c * 3 + 2];
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (nx * nx + ny * ny + nz * nz > eps) indices.push(a, b, c);
}

function newellNormal(points: Vec3[]): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const n = normalize([nx, ny, nz]);
  if (!Number.isFinite(n[0])) return [0, 1, 0];
  return length([nx, ny, nz]) < 1e-12 ? [0, 1, 0] : n;
}

/** Flat-shaded geometry from polygon faces. If `center` is given convex faces are auto-oriented outward. */
export function flatFaces(
  faces: Vec3[][],
  center?: Vec3,
  faceUvs?: Array<Array<[number, number]> | undefined>,
): Geometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  for (let fi = 0; fi < faces.length; fi++) {
    const face = faces[fi];
    if (face.length < 3) continue;
    let n = newellNormal(face);
    let flip = false;
    if (center) {
      const c: Vec3 = [0, 0, 0];
      for (const p of face) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
      c[0] /= face.length; c[1] /= face.length; c[2] /= face.length;
      if (dot(n, sub(c, center)) < 0) {
        n = [-n[0], -n[1], -n[2]];
        flip = true;
      }
    }
    const fuv = faceUvs?.[fi];
    const uvAt = (k: number, p: Vec3): [number, number] =>
      fuv && fuv.length === face.length ? fuv[k] : boxUv(p[0], p[1], p[2], n[0], n[1], n[2], 1);
    // Fan triangulate; reverse winding when the normal was flipped so winding
    // and shading normal always agree (needed for backface culling).
    for (let i = 1; i < face.length - 1; i++) {
      const i0 = 0, i1 = i, i2 = i + 1;
      const a = face[i0], b = face[i1], c = face[i2];
      const cr = cross(sub(b, a), sub(c, a));
      if (length(cr) < 1e-12) continue;
      const base = positions.length / 3;
      const ua = uvAt(i0, a), ub = uvAt(i1, b), uc = uvAt(i2, c);
      if (flip) {
        positions.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
        uv.push(ua[0], ua[1], uc[0], uc[1], ub[0], ub[1]);
      } else {
        positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
      }
      normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
      indices.push(base, base + 1, base + 2);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    uv: new Float32Array(uv),
  };
}

/** Convert any indexed triangle soup into non-indexed flat-shaded geometry. */
export function flatGeometry(positions: ArrayLike<number>, indices: ArrayLike<number>, uvs?: ArrayLike<number>): Geometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const hasUvs = uvs !== undefined && uvs.length === (positions.length / 3) * 2;
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
    const a: Vec3 = [positions[ia * 3], positions[ia * 3 + 1], positions[ia * 3 + 2]];
    const b: Vec3 = [positions[ib * 3], positions[ib * 3 + 1], positions[ib * 3 + 2]];
    const c: Vec3 = [positions[ic * 3], positions[ic * 3 + 1], positions[ic * 3 + 2]];
    const cr = cross(sub(b, a), sub(c, a));
    if (length(cr) < 1e-12) continue;
    const n = normalize(cr);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nor.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
    if (hasUvs) {
      uv.push(uvs![ia * 2], uvs![ia * 2 + 1], uvs![ib * 2], uvs![ib * 2 + 1], uvs![ic * 2], uvs![ic * 2 + 1]);
    } else {
      for (const p of [a, b, c]) {
        const q = boxUv(p[0], p[1], p[2], n[0], n[1], n[2], 1);
        uv.push(q[0], q[1]);
      }
    }
  }
  const count = pos.length / 3;
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: idx,
    uv: new Float32Array(uv),
  };
}

/** Area-weighted smooth vertex normals for an indexed mesh. */
export function smoothNormals(positions: ArrayLike<number>, indices: ArrayLike<number>): Float32Array {
  const count = positions.length / 3;
  const acc = new Float64Array(count * 3);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
    const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
    const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
    const cx = positions[ic * 3], cy = positions[ic * 3 + 1], cz = positions[ic * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const v of [ia, ib, ic]) {
      acc[v * 3] += nx;
      acc[v * 3 + 1] += ny;
      acc[v * 3 + 2] += nz;
    }
  }
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = acc[i * 3], y = acc[i * 3 + 1], z = acc[i * 3 + 2];
    const l = Math.hypot(x, y, z);
    if (l < 1e-12) {
      out[i * 3] = 0; out[i * 3 + 1] = 1; out[i * 3 + 2] = 0;
    } else {
      out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Box
// ---------------------------------------------------------------------------

export interface BoxOptions {
  size: Vec3;
  /** Chamfer width in metres (0 = sharp box). Clamped to 45% of the smallest half-extent. */
  bevel?: number;
}

/** Pack each polygon face into its own non-overlapping UV island grid cell (1 UV unit = 1 m). */
function islandFaceUvs(faces: Vec3[][], columns = 4): Array<Array<[number, number]>> {
  const normals = faces.map((f) => newellNormal(f));
  const raw: Array<Array<[number, number]>> = [];
  let span = 0;
  for (let fi = 0; fi < faces.length; fi++) {
    const n = normals[fi];
    const fuv: Array<[number, number]> = [];
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of faces[fi]) {
      const [u, v] = boxUv(p[0], p[1], p[2], n[0], n[1], n[2], 1);
      fuv.push([u, v]);
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    span = Math.max(span, maxU - minU, maxV - minV);
    raw.push(fuv.map(([u, v]) => [u - minU, v - minV]));
  }
  const gap = Math.max(1e-4, span * 0.01);
  const cell = span + gap;
  return raw.map((fuv, fi) => {
    const ox = (fi % columns) * cell;
    const oy = Math.floor(fi / columns) * cell;
    return fuv.map(([u, v]) => [u + ox, v + oy] as [number, number]);
  });
}

export function box(opts: BoxOptions): Geometry {
  const [w, h, d] = opts.size;
  if (!(w > 0 && h > 0 && d > 0)) throw new Error("box: size must be positive");
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const maxB = Math.min(hx, hy, hz) * 0.45;
  const b = Math.max(0, Math.min(opts.bevel ?? 0, maxB));

  if (b < 1e-6) {
    const faces: Vec3[][] = [
      [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]],
      [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]],
      [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]],
      [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]],
      [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]],
      [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]],
    ];
    return flatFaces(faces, [0, 0, 0], islandFaceUvs(faces));
  }

  const faces: Vec3[][] = [];
  // 6 main faces
  for (const sx of [-1, 1]) faces.push([
    [sx * hx, -(hy - b), -(hz - b)], [sx * hx, hy - b, -(hz - b)],
    [sx * hx, hy - b, hz - b], [sx * hx, -(hy - b), hz - b],
  ]);
  for (const sy of [-1, 1]) faces.push([
    [-(hx - b), sy * hy, -(hz - b)], [hx - b, sy * hy, -(hz - b)],
    [hx - b, sy * hy, hz - b], [-(hx - b), sy * hy, hz - b],
  ]);
  for (const sz of [-1, 1]) faces.push([
    [-(hx - b), -(hy - b), sz * hz], [hx - b, -(hy - b), sz * hz],
    [hx - b, hy - b, sz * hz], [-(hx - b), hy - b, sz * hz],
  ]);
  // 12 edge chamfers
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    // edge along Z
    faces.push([
      [sx * hx, sy * (hy - b), hz - b], [sx * (hx - b), sy * hy, hz - b],
      [sx * (hx - b), sy * hy, -(hz - b)], [sx * hx, sy * (hy - b), -(hz - b)],
    ]);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    // edge along Y
    faces.push([
      [sx * hx, hy - b, sz * (hz - b)], [sx * (hx - b), hy - b, sz * hz],
      [sx * (hx - b), -(hy - b), sz * hz], [sx * hx, -(hy - b), sz * (hz - b)],
    ]);
  }
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    // edge along X
    faces.push([
      [hx - b, sy * hy, sz * (hz - b)], [hx - b, sy * (hy - b), sz * hz],
      [-(hx - b), sy * (hy - b), sz * hz], [-(hx - b), sy * hy, sz * (hz - b)],
    ]);
  }
  // 8 corner triangles
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    faces.push([
      [sx * hx, sy * (hy - b), sz * (hz - b)],
      [sx * (hx - b), sy * hy, sz * (hz - b)],
      [sx * (hx - b), sy * (hy - b), sz * hz],
    ]);
  }
  return flatFaces(faces, [0, 0, 0], islandFaceUvs(faces));
}

// ---------------------------------------------------------------------------
// Cylinder / cone / caps
// ---------------------------------------------------------------------------

export interface CylinderOptions {
  radius?: number;
  radiusTop?: number;
  radiusBottom?: number;
  height: number;
  segments?: number;
  cap?: boolean;
  flat?: boolean;
}

function buildCap(
  radius: number,
  y: number,
  up: boolean,
  segments: number,
  phiStart = 0,
  phiLength = TAU,
  uvOffset: [number, number] = [0, 0],
): Geometry {
  const positions: number[] = [0, y, 0];
  const normals: number[] = [0, up ? 1 : -1, 0];
  const uv: number[] = [uvOffset[0], uvOffset[1]];
  for (let i = 0; i <= segments; i++) {
    const a = phiStart + (i / segments) * phiLength;
    const c = Math.cos(a), s = Math.sin(a);
    positions.push(radius * c, y, radius * s);
    normals.push(0, up ? 1 : -1, 0);
    uv.push(uvOffset[0] + radius * c, uvOffset[1] + radius * s);
  }
  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const ri = 1 + i, rn = 1 + i + 1;
    if (up) pushTri(indices, positions, 0, rn, ri);
    else pushTri(indices, positions, 0, ri, rn);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    uv: new Float32Array(uv),
  };
}

export function cylinder(opts: CylinderOptions): Geometry {
  const rt = opts.radiusTop ?? opts.radius ?? opts.radiusBottom ?? 0.5;
  const rb = opts.radiusBottom ?? opts.radius ?? opts.radiusTop ?? 0.5;
  const h = opts.height;
  const seg = Math.max(3, Math.floor(opts.segments ?? 24));
  if (!(h > 0) || rt < 0 || rb < 0 || (rt === 0 && rb === 0)) {
    throw new Error("cylinder: height must be positive and at least one radius non-zero");
  }
  const y0 = -h / 2, y1 = h / 2;
  const sideR = (rb + rt) / 2;
  const sideUmax = TAU * sideR;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(rb * c, y0, rb * s, rt * c, y1, rt * s);
    const n = normalize([c * h, rb - rt, s * h]);
    nor.push(n[0], n[1], n[2], n[0], n[1], n[2]);
    const u = (i / seg) * sideUmax;
    uv.push(u, 0, u, h);
  }
  const idx: number[] = [];
  for (let i = 0; i < seg; i++) {
    const b0 = i * 2, t0 = i * 2 + 1, b1 = (i + 1) * 2, t1 = (i + 1) * 2 + 1;
    pushTri(idx, pos, b0, t0, t1);
    pushTri(idx, pos, b0, t1, b1);
  }
  const side: Geometry = opts.flat
    ? flatGeometry(pos, idx, uv)
    : {
        positions: new Float32Array(pos),
        normals: new Float32Array(nor),
        indices: new Uint32Array(idx),
        uv: new Float32Array(uv),
      };
  const parts = [side];
  if (opts.cap !== false) {
    const gap = Math.max(1e-4, Math.max(rt, rb, h) * 0.01);
    if (rt > 1e-9) parts.push(buildCap(rt, y1, true, seg, 0, TAU, [sideUmax + gap + rt, h + gap + rt]));
    if (rb > 1e-9) {
      parts.push(buildCap(rb, y0, false, seg, 0, TAU, [
        sideUmax + gap + rb,
        h + gap + 2 * rt + gap + rb,
      ]));
    }
  }
  return mergeGeometries(parts);
}

export function cone(opts: Omit<CylinderOptions, "radiusTop" | "radiusBottom"> & { radius: number }): Geometry {
  return cylinder({ ...opts, radiusTop: 0, radiusBottom: opts.radius });
}

// ---------------------------------------------------------------------------
// Sphere
// ---------------------------------------------------------------------------

export interface SphereOptions {
  radius?: number;
  widthSegments?: number;
  heightSegments?: number;
  phiStart?: number;
  phiLength?: number;
  thetaStart?: number;
  thetaLength?: number;
  flat?: boolean;
}

export function sphere(opts: SphereOptions = {}): Geometry {
  const r = opts.radius ?? 1;
  const ws = Math.max(3, Math.floor(opts.widthSegments ?? 24));
  const hs = Math.max(2, Math.floor(opts.heightSegments ?? 16));
  const phiStart = opts.phiStart ?? 0;
  const phiLength = opts.phiLength ?? TAU;
  const thetaStart = opts.thetaStart ?? 0;
  const thetaLength = opts.thetaLength ?? Math.PI;
  if (!(r > 0)) throw new Error("sphere: radius must be positive");
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= hs; i++) {
    const theta = thetaStart + (i / hs) * thetaLength;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let j = 0; j <= ws; j++) {
      const phi = phiStart + (j / ws) * phiLength;
      const x = st * Math.cos(phi), y = ct, z = st * Math.sin(phi);
      pos.push(r * x, r * y, r * z);
      nor.push(x, y, z);
      uv.push(phi * r, theta * r);
    }
  }
  const row = ws + 1;
  for (let i = 0; i < hs; i++) {
    for (let j = 0; j < ws; j++) {
      const a = i * row + j, b = a + 1, c = (i + 1) * row + j, d = c + 1;
      pushTri(idx, pos, a, b, d);
      pushTri(idx, pos, a, d, c);
    }
  }
  if (opts.flat) return flatGeometry(pos, idx, uv);
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
    uv: new Float32Array(uv),
  };
}

// ---------------------------------------------------------------------------
// Torus (hole axis = Y)
// ---------------------------------------------------------------------------

export interface TorusOptions {
  radius?: number;
  tube?: number;
  radialSegments?: number;
  tubularSegments?: number;
  arc?: number;
  flat?: boolean;
}

export function torus(opts: TorusOptions = {}): Geometry {
  const R = opts.radius ?? 1;
  const r = opts.tube ?? 0.25;
  const rad = Math.max(3, Math.floor(opts.radialSegments ?? 12));
  const tub = Math.max(3, Math.floor(opts.tubularSegments ?? 32));
  const arc = opts.arc ?? TAU;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const stride = rad + 1;
  for (let i = 0; i <= tub; i++) {
    const phi = (i / tub) * arc;
    const cp = Math.cos(phi), sp = Math.sin(phi);
    const vv = phi * R;
    for (let j = 0; j <= rad; j++) {
      const theta = (j / rad) * TAU;
      const ct = Math.cos(theta), st = Math.sin(theta);
      pos.push((R + r * ct) * cp, r * st, (R + r * ct) * sp);
      nor.push(ct * cp, st, ct * sp);
      uv.push(theta * r, vv);
    }
  }
  for (let i = 0; i < tub; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * stride + j, b = (i + 1) * stride + j, c = (i + 1) * stride + j + 1, d = i * stride + j + 1;
      // Outward winding: (a, d, c) and (a, c, b) for angle +phi / +theta.
      pushTri(idx, pos, a, d, c);
      pushTri(idx, pos, a, c, b);
    }
  }
  if (opts.flat) return flatGeometry(pos, idx, uv);
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
    uv: new Float32Array(uv),
  };
}

// ---------------------------------------------------------------------------
// Lathe (revolve an [r, y] profile around Y)
// ---------------------------------------------------------------------------

export interface LatheOptions {
  /** Profile as [radius, y] pairs, ordered bottom-to-top. A profile at r = 0 closes cleanly. */
  profile: Array<[number, number]>;
  segments?: number;
  phiStart?: number;
  phiLength?: number;
  cap?: boolean;
  flat?: boolean;
}

export function lathe(opts: LatheOptions): Geometry {
  if (!opts.profile || opts.profile.length < 2) throw new Error("lathe: profile needs at least 2 points");
  let profile = opts.profile.map(([r, y]) => [r, y] as [number, number]);
  for (const [r] of profile) if (r < 0) throw new Error("lathe: radius must be >= 0");
  if (profile[0][1] > profile[profile.length - 1][1]) profile = profile.reverse();
  const seg = Math.max(3, Math.floor(opts.segments ?? 24));
  const phiStart = opts.phiStart ?? 0;
  const phiLength = opts.phiLength ?? TAU;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const row = seg + 1;
  let maxR = 0;
  for (const [r] of profile) if (r > maxR) maxR = r;
  const uRadius = maxR > 1e-9 ? maxR : 1;
  const arc: number[] = [0];
  for (let k = 1; k < profile.length; k++) {
    arc.push(arc[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  }
  const sideUmax = phiLength * uRadius;
  const sideVmax = arc[arc.length - 1];

  for (let k = 0; k < profile.length; k++) {
    const [r, y] = profile[k];
    const prev = profile[Math.max(0, k - 1)];
    const next = profile[Math.min(profile.length - 1, k + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    let nr = dy;
    let ny = -dr;
    if (r < 1e-9) {
      nr = 0;
      ny = dr > 1e-9 ? -1 : dr < -1e-9 ? 1 : 0;
    }
    const nl = Math.hypot(nr, ny);
    if (nl > 1e-12) { nr /= nl; ny /= nl; } else { nr = 1; ny = 0; }
    for (let i = 0; i <= seg; i++) {
      const phi = phiStart + (i / seg) * phiLength;
      const c = Math.cos(phi), s = Math.sin(phi);
      pos.push(r * c, y, r * s);
      nor.push(nr * c, ny, nr * s);
      uv.push((i / seg) * sideUmax, arc[k]);
    }
  }
  for (let k = 0; k < profile.length - 1; k++) {
    for (let i = 0; i < seg; i++) {
      const p00 = k * row + i, p01 = p00 + 1;
      const p10 = (k + 1) * row + i, p11 = p10 + 1;
      pushTri(idx, pos, p00, p10, p11);
      pushTri(idx, pos, p00, p11, p01);
    }
  }

  const gap = Math.max(1e-4, Math.max(maxR, sideVmax) * 0.01);
  const r0 = profile[0][0], r1 = profile[profile.length - 1][0];
  const topY = profile[profile.length - 1][1];
  const botY = profile[0][1];
  const side: Geometry = opts.flat
    ? flatGeometry(pos, idx, uv)
    : {
        positions: new Float32Array(pos),
        normals: new Float32Array(nor),
        indices: new Uint32Array(idx),
        uv: new Float32Array(uv),
      };
  const parts: Geometry[] = [side];
  if (opts.cap !== false) {
    if (r1 > 1e-9) {
      parts.push(buildCap(r1, topY, true, seg, phiStart, phiLength, [
        sideUmax + gap + r1,
        sideVmax + gap + r1,
      ]));
    }
    if (r0 > 1e-9) {
      parts.push(buildCap(r0, botY, false, seg, phiStart, phiLength, [
        sideUmax + gap + r0,
        sideVmax + gap + 2 * r1 + gap + r0,
      ]));
    }
  }
  return mergeGeometries(parts);
}

// ---------------------------------------------------------------------------
// 2D polygon helpers, extrude, loft
// ---------------------------------------------------------------------------

function signedArea2D(points: Array<[number, number]>): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i], q = points[(i + 1) % points.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function cleanPolygon(points: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-9) out.push([p[0], p[1]]);
  }
  if (out.length > 1) {
    const first = out[0], last = out[out.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-9) out.pop();
  }
  if (out.length < 3) throw new Error("polygon needs at least 3 distinct points");
  if (signedArea2D(out) < 0) out.reverse();
  return out;
}

function pointInTriangle(p: [number, number], a: [number, number], b: [number, number], c: [number, number]): boolean {
  const d1 = (p[0] - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (p[1] - b[1]);
  const d2 = (p[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (p[1] - c[1]);
  const d3 = (p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1]);
  const neg = d1 < -1e-12 || d2 < -1e-12 || d3 < -1e-12;
  const pos = d1 > 1e-12 || d2 > 1e-12 || d3 > 1e-12;
  return !(neg && pos);
}

/** Ear-clipping triangulation of a simple polygon. Returns triples of vertex indices in CCW order. */
export function triangulatePolygon(input: Array<[number, number]>): number[] {
  const pts = cleanPolygon(input);
  const ids = pts.map((_, i) => i);
  const tris: number[] = [];
  let guard = 0;
  while (ids.length > 3 && guard++ < 10000) {
    let clipped = false;
    const n = ids.length;
    for (let k = 0; k < n; k++) {
      const ia = ids[(k - 1 + n) % n], ib = ids[k], ic = ids[(k + 1) % n];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cr <= 1e-12) continue;
      let hasInside = false;
      for (const j of ids) {
        if (j === ia || j === ib || j === ic) continue;
        if (pointInTriangle(pts[j], a, b, c)) { hasInside = true; break; }
      }
      if (hasInside) continue;
      tris.push(ia, ib, ic);
      ids.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) throw new Error("polygon triangulation failed (self-intersecting or degenerate outline)");
  }
  if (ids.length === 3) {
    const a = pts[ids[0]], b = pts[ids[1]], c = pts[ids[2]];
    const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cr <= 1e-12) throw new Error("polygon triangulation failed (self-intersecting or degenerate outline)");
    tris.push(ids[0], ids[1], ids[2]);
  }
  return tris;
}

export interface ExtrudeOptions {
  /** Simple polygon outline in XY (counter-clockwise or clockwise). */
  points: Array<[number, number]>;
  /** Thickness along Z, centred on z = 0. */
  depth: number;
}

export function extrude(opts: ExtrudeOptions): Geometry {
  if (!(opts.depth > 0)) throw new Error("extrude: depth must be positive");
  const pts = cleanPolygon(opts.points);
  const tris = triangulatePolygon(pts);
  const zf = opts.depth / 2, zb = -opts.depth / 2;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const spanY = maxY - minY;
  const gap = Math.max(1e-4, Math.max(opts.depth, spans(pts), maxX - minX, spanY) * 0.01);
  const frontBase = opts.depth + gap;
  const backBase = frontBase + spanY + gap;
  const faces: Vec3[][] = [];
  const faceUvs: Array<Array<[number, number]>> = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]], b = pts[tris[i + 1]], c = pts[tris[i + 2]];
    faces.push([[a[0], a[1], zf], [b[0], b[1], zf], [c[0], c[1], zf]]);
    faceUvs.push([
      [a[0] - minX, frontBase + a[1] - minY],
      [b[0] - minX, frontBase + b[1] - minY],
      [c[0] - minX, frontBase + c[1] - minY],
    ]);
    faces.push([[a[0], a[1], zb], [c[0], c[1], zb], [b[0], b[1], zb]]);
    faceUvs.push([
      [a[0] - minX, backBase + a[1] - minY],
      [c[0] - minX, backBase + c[1] - minY],
      [b[0] - minX, backBase + b[1] - minY],
    ]);
  }
  const n = pts.length;
  let prefix = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    faces.push([[a[0], a[1], zf], [a[0], a[1], zb], [b[0], b[1], zb], [b[0], b[1], zf]]);
    faceUvs.push([
      [prefix, opts.depth],
      [prefix, 0],
      [prefix + segLen, 0],
      [prefix + segLen, opts.depth],
    ]);
    prefix += segLen;
  }
  return flatFaces(faces, undefined, faceUvs);
}

function spans(points: Array<[number, number]>): number {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return Math.max(maxX - minX, maxY - minY);
}

export interface LoftSection {
  z: number;
  /** Closed cross-section outline in XY, same point count for every section. */
  points: Array<[number, number]>;
}

export interface LoftOptions {
  sections: LoftSection[];
  cap?: boolean;
  /** Smooth across sections/rings while keeping duplicate-point seams sharp (default true). */
  smooth?: boolean;
}

/** Bake a transform into a copy of a geometry (positions + normals; UVs preserved, tangents recomputed lazily). */
export function transformGeometry(g: Geometry, transform: TransformInput): Geometry {
  const m = composeMatrix(transform);
  const nm = normalMatrix(m);
  const count = g.positions.length / 3;
  const positions = new Float32Array(g.positions.length);
  const normals = new Float32Array(g.positions.length);
  for (let i = 0; i < count; i++) {
    const p = transformPoint(m, [g.positions[i * 3], g.positions[i * 3 + 1], g.positions[i * 3 + 2]]);
    positions[i * 3] = p[0];
    positions[i * 3 + 1] = p[1];
    positions[i * 3 + 2] = p[2];
    const n = applyNormalMatrix(nm, [g.normals[i * 3], g.normals[i * 3 + 1], g.normals[i * 3 + 2]]);
    normals[i * 3] = n[0];
    normals[i * 3 + 1] = n[1];
    normals[i * 3 + 2] = n[2];
  }
  const uv = new Float32Array(ensureGeometryUv(g));
  return { positions, normals, indices: new Uint32Array(g.indices), uv };
}

// ---------------------------------------------------------------------------
// Tube along a polyline (ropes, rails, pipes)
// ---------------------------------------------------------------------------

export interface TubeOptions {
  /** Polyline points; the tube passes through every point. */
  points: Vec3[];
  radius: number;
  radialSegments?: number;
  closed?: boolean;
  caps?: boolean;
}

export function tube(opts: TubeOptions): Geometry {
  if (!opts.points || opts.points.length < 2) throw new Error("tube: need at least 2 points");
  if (!(opts.radius > 0)) throw new Error("tube: radius must be positive");
  const pts: Vec3[] = opts.points.map((p) => [p[0], p[1], p[2]]);
  const n = pts.length;
  const closed = opts.closed === true;
  const rad = Math.max(3, Math.floor(opts.radialSegments ?? 8));
  const radius = opts.radius;

  // Tangents.
  const tangents: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    let prev = i - 1;
    let next = i + 1;
    if (closed) {
      prev = (prev + n) % n;
      next = next % n;
    } else {
      if (prev < 0) prev = 0;
      if (next > n - 1) next = n - 1;
    }
    const d = sub(pts[next], pts[prev]);
    tangents.push(length(d) < 1e-12 ? (i > 0 ? [...tangents[i - 1]] as Vec3 : [0, 0, 1]) : normalize(d));
  }

  // Parallel-transport frames (project the previous normal onto each new ring plane).
  const framesN: Vec3[] = [];
  const framesB: Vec3[] = [];
  const t0 = tangents[0];
  const ref: Vec3 = Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nrm = normalize(cross(cross(t0, ref), t0));
  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    const d = dot(nrm, t);
    let cand: Vec3 = [nrm[0] - t[0] * d, nrm[1] - t[1] * d, nrm[2] - t[2] * d];
    if (length(cand) < 1e-6) {
      const alt: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      cand = normalize(cross(cross(t, alt), t));
    }
    nrm = normalize(cand);
    framesN.push(nrm);
    framesB.push(normalize(cross(t, nrm)));
  }

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ringCount = closed ? n + 1 : n;
  const arcLen: number[] = [0];
  for (let i = 1; i < n; i++) arcLen.push(arcLen[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const extra = closed ? Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1], pts[0][2] - pts[n - 1][2]) : 0;
  const totalLen = arcLen[n - 1] + extra;
  const circum = TAU * radius;
  // Duplicate each ring's seam column (rad + 1 columns) so the wrapped quad has
  // continuous UVs instead of a stretched triangle across the whole strip.
  const cols = rad + 1;
  for (let r = 0; r < ringCount; r++) {
    const pi = r % n;
    const c = pts[pi], N = framesN[pi], B = framesB[pi];
    const v = closed && r === n ? totalLen : arcLen[pi];
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = N[0] * ca + B[0] * sa;
      const ny = N[1] * ca + B[1] * sa;
      const nz = N[2] * ca + B[2] * sa;
      pos.push(c[0] + nx * radius, c[1] + ny * radius, c[2] + nz * radius);
      nor.push(nx, ny, nz);
      uv.push((j / rad) * circum, v);
    }
  }
  const segs = closed ? n : n - 1;
  for (let r = 0; r < segs; r++) {
    const r0 = r * cols;
    const r1 = (r + 1) * cols;
    for (let j = 0; j < rad; j++) {
      const a = r0 + j, b = r1 + j, c = r1 + j + 1, d = r0 + j + 1;
      pushTri(idx, pos, a, c, b);
      pushTri(idx, pos, a, d, c);
    }
  }
  if (!closed && opts.caps !== false) {
    const addCap = (ring: number, pointIndex: number, outward: 1 | -1): void => {
      const t = tangents[pointIndex];
      const c = pts[pointIndex];
      const base = pos.length / 3;
      const ringUv = outward === -1 ? [circum + radius, radius] : [circum + radius, totalLen + 2 * radius + radius];
      pos.push(c[0], c[1], c[2]);
      nor.push(t[0] * outward, t[1] * outward, t[2] * outward);
      uv.push(ringUv[0], ringUv[1]);
      for (let j = 0; j < rad; j++) {
        const src = (ring * cols + j) * 3;
        const dx = pos[src] - c[0], dy = pos[src + 1] - c[1], dz = pos[src + 2] - c[2];
        const rx = dx * framesN[pointIndex][0] + dy * framesN[pointIndex][1] + dz * framesN[pointIndex][2];
        const ry = dx * framesB[pointIndex][0] + dy * framesB[pointIndex][1] + dz * framesB[pointIndex][2];
        pos.push(pos[src], pos[src + 1], pos[src + 2]);
        nor.push(t[0] * outward, t[1] * outward, t[2] * outward);
        uv.push(ringUv[0] + rx, ringUv[1] + ry);
      }
      for (let j = 0; j < rad; j++) {
        const a = base + 1 + j;
        const b = base + 1 + ((j + 1) % rad);
        if (outward === 1) pushTri(idx, pos, base, a, b);
        else pushTri(idx, pos, base, b, a);
      }
    };
    addCap(0, 0, -1);
    addCap(n - 1, n - 1, 1);
  }
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
    uv: new Float32Array(uv),
  };
}

export function loft(opts: LoftOptions): Geometry {
  if (!opts.sections || opts.sections.length < 2) throw new Error("loft: need at least 2 sections");
  const N = opts.sections[0].points.length;
  if (N < 3) throw new Error("loft: each section needs at least 3 points");
  for (const s of opts.sections) {
    if (s.points.length !== N) throw new Error("loft: all sections must have the same number of points");
  }
  const flip = signedArea2D(opts.sections[0].points) < 0;
  const sections = opts.sections
    .map((s) => ({ z: s.z, points: flip ? [...s.points].reverse() : [...s.points] }))
    .sort((a, b) => a.z - b.z);
  const pos: number[] = [];
  const uv: number[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of sections) {
    for (const [x, y] of s.points) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const perim: number[] = [0];
  for (let i = 1; i <= N; i++) {
    const a = sections[0].points[i - 1], b = sections[0].points[i % N];
    perim.push(perim[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const perimTotal = perim[N];
  const zU: number[] = [0];
  for (let s = 1; s < sections.length; s++) zU.push(zU[s - 1] + Math.abs(sections[s].z - sections[s - 1].z));
  // Duplicate the closing point of each section (N + 1 columns) so the seam
  // triangle keeps continuous UVs (u = perimTotal instead of wrapping to 0).
  const cols = N + 1;
  for (let s = 0; s < sections.length; s++) {
    const pts = sections[s].points;
    for (let i = 0; i <= N; i++) {
      const p = pts[i % N];
      pos.push(p[0], p[1], sections[s].z);
      uv.push(perim[i], zU[s]);
    }
  }
  const idx: number[] = [];
  const faceNormal = (i0: number, i1: number, i2: number): Vec3 => {
    const a = i0 * 3, b = i1 * 3, c = i2 * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < N; i++) {
      const a = s * cols + i, b = s * cols + i + 1, c = (s + 1) * cols + i, d = (s + 1) * cols + i + 1;
      // Pick the diagonal that keeps both triangles consistently wound on twisted quads.
      const a1 = faceNormal(a, b, d), a2 = faceNormal(a, d, c);
      const dotA = dot(a1, a2);
      if (dotA >= 0) {
        pushTri(idx, pos, a, b, d);
        pushTri(idx, pos, a, d, c);
      } else {
        const b1 = faceNormal(b, d, c), b2 = faceNormal(a, b, c);
        if (dot(b1, b2) > dotA) {
          pushTri(idx, pos, a, b, c);
          pushTri(idx, pos, b, d, c);
        } else {
          pushTri(idx, pos, a, b, d);
          pushTri(idx, pos, a, d, c);
        }
      }
    }
  }
  let side: Geometry;
  if (opts.smooth === false) {
    side = flatGeometry(pos, idx, uv);
  } else {
    const normals = smoothNormals(pos, idx);
    // Weld the duplicated seam columns for smooth normals across the seam.
    for (let s = 0; s < sections.length; s++) {
      const a = (s * cols) * 3, b = (s * cols + N) * 3;
      const x = normals[a] + normals[b], y = normals[a + 1] + normals[b + 1], z = normals[a + 2] + normals[b + 2];
      const l = Math.hypot(x, y, z);
      if (l > 1e-12) {
        normals[a] = normals[b] = x / l;
        normals[a + 1] = normals[b + 1] = y / l;
        normals[a + 2] = normals[b + 2] = z / l;
      }
    }
    side = {
      positions: new Float32Array(pos),
      normals,
      indices: new Uint32Array(idx),
      uv: new Float32Array(uv),
    };
  }
  const parts: Geometry[] = [side];
  if (opts.cap !== false) {
    const capPos: number[] = [];
    const capNor: number[] = [];
    const capUv: number[] = [];
    const capIdx: number[] = [];
    const capGap = Math.max(1e-4, Math.max(perimTotal, zU[zU.length - 1]) * 0.01);
    const addCap = (section: LoftSection, front: boolean) => {
      const pts = cleanPolygon(section.points);
      const tris = triangulatePolygon(pts);
      const base = capPos.length / 3;
      const capOffU = perimTotal + capGap;
      const capOffV = (front ? zU[zU.length - 1] : 0) + (front ? capGap : 0) + (front ? maxY - minY + capGap : 0);
      void capOffV;
      for (const [x, y] of pts) {
        capPos.push(x, y, section.z);
        capNor.push(0, 0, front ? 1 : -1);
        capUv.push(toRingUv(x, y)[0], capOffU + toRingUv(x, y)[1]);
      }
      function toRingUv(x: number, y: number): [number, number] {
        return [x - minX, y - minY + (front ? 0 : maxY - minY + capGap)];
      }
      for (let i = 0; i < tris.length; i += 3) {
        if (front) capIdx.push(base + tris[i], base + tris[i + 1], base + tris[i + 2]);
        else capIdx.push(base + tris[i], base + tris[i + 2], base + tris[i + 1]);
      }
    };
    addCap(sections[0], false);
    addCap(sections[sections.length - 1], true);
    parts.push({
      positions: new Float32Array(capPos),
      normals: new Float32Array(capNor),
      indices: new Uint32Array(capIdx),
      uv: new Float32Array(capUv),
    });
  }
  return mergeGeometries(parts);
}
