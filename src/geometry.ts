// Procedural geometry helpers. Every builder returns indexed triangle geometry
// with positions, unit normals and uint32 indices. Right-handed, Y up, metres.

import {
  TAU,
  type TransformInput,
  type Vec3,
  normalize,
  cross,
  sub,
  add,
  scale,
  length,
  dot,
  composeMatrix,
  normalMatrix,
  transformPoint,
  applyNormalMatrix,
} from "./core.ts";

export interface Geometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export function vertexCount(g: Geometry): number {
  return g.positions.length / 3;
}

export function triangleCount(g: Geometry): number {
  return g.indices.length / 3;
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
  const indices = new Uint32Array(iCount);
  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    positions.set(p.positions, vOff * 3);
    normals.set(p.normals, vOff * 3);
    for (let i = 0; i < p.indices.length; i++) indices[iOff + i] = p.indices[i] + vOff;
    vOff += p.positions.length / 3;
    iOff += p.indices.length;
  }
  return { positions, normals, indices };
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
export function flatFaces(faces: Vec3[][], center?: Vec3): Geometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const face of faces) {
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
    // Fan triangulate; reverse winding when the normal was flipped so winding
    // and shading normal always agree (needed for backface culling).
    for (let i = 1; i < face.length - 1; i++) {
      const a = face[0], b = face[i], c = face[i + 1];
      const cr = cross(sub(b, a), sub(c, a));
      if (length(cr) < 1e-12) continue;
      const base = positions.length / 3;
      if (flip) {
        positions.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
      } else {
        positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
      normals.push(n[0], n[1], n[2], n[0], n[1], n[2], n[0], n[1], n[2]);
      indices.push(base, base + 1, base + 2);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

/** Convert any indexed triangle soup into non-indexed flat-shaded geometry. */
export function flatGeometry(positions: ArrayLike<number>, indices: ArrayLike<number>): Geometry {
  const pos: number[] = [];
  const nor: number[] = [];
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
  }
  const count = pos.length / 3;
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = i;
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: idx,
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
    return flatFaces(faces, [0, 0, 0]);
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
  return flatFaces(faces, [0, 0, 0]);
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
): Geometry {
  const positions: number[] = [0, y, 0];
  const normals: number[] = [0, up ? 1 : -1, 0];
  for (let i = 0; i <= segments; i++) {
    const a = phiStart + (i / segments) * phiLength;
    positions.push(radius * Math.cos(a), y, radius * Math.sin(a));
    normals.push(0, up ? 1 : -1, 0);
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
  const pos: number[] = [];
  const nor: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * TAU;
    const c = Math.cos(a), s = Math.sin(a);
    pos.push(rb * c, y0, rb * s, rt * c, y1, rt * s);
    const n = normalize([c * h, rb - rt, s * h]);
    nor.push(n[0], n[1], n[2], n[0], n[1], n[2]);
  }
  const idx: number[] = [];
  for (let i = 0; i < seg; i++) {
    const b0 = i * 2, t0 = i * 2 + 1, b1 = (i + 1) * 2, t1 = (i + 1) * 2 + 1;
    pushTri(idx, pos, b0, t0, t1);
    pushTri(idx, pos, b0, t1, b1);
  }
  const side: Geometry = opts.flat
    ? flatGeometry(pos, idx)
    : {
        positions: new Float32Array(pos),
        normals: new Float32Array(nor),
        indices: new Uint32Array(idx),
      };
  const parts = [side];
  if (opts.cap !== false) {
    if (rt > 1e-9) parts.push(buildCap(rt, y1, true, seg));
    if (rb > 1e-9) parts.push(buildCap(rb, y0, false, seg));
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
  const idx: number[] = [];
  for (let i = 0; i <= hs; i++) {
    const theta = thetaStart + (i / hs) * thetaLength;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let j = 0; j <= ws; j++) {
      const phi = phiStart + (j / ws) * phiLength;
      const x = st * Math.cos(phi), y = ct, z = st * Math.sin(phi);
      pos.push(r * x, r * y, r * z);
      nor.push(x, y, z);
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
  if (opts.flat) return flatGeometry(pos, idx);
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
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
  const idx: number[] = [];
  for (let i = 0; i <= tub; i++) {
    const phi = (i / tub) * arc;
    const cp = Math.cos(phi), sp = Math.sin(phi);
    for (let j = 0; j < rad; j++) {
      const theta = (j / rad) * TAU;
      const ct = Math.cos(theta), st = Math.sin(theta);
      pos.push((R + r * ct) * cp, r * st, (R + r * ct) * sp);
      nor.push(ct * cp, st, ct * sp);
    }
  }
  for (let i = 0; i < tub; i++) {
    for (let j = 0; j < rad; j++) {
      const j1 = (j + 1) % rad;
      const a = i * rad + j, b = (i + 1) * rad + j, c = (i + 1) * rad + j1, d = i * rad + j1;
      // Outward winding: (a, d, c) and (a, c, b) for angle +phi / +theta.
      pushTri(idx, pos, a, d, c);
      pushTri(idx, pos, a, c, b);
    }
  }
  if (opts.flat) return flatGeometry(pos, idx);
  return {
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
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
  const idx: number[] = [];
  const row = seg + 1;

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

  if (opts.flat) {
    const parts: Geometry[] = [flatGeometry(pos, idx)];
    if (opts.cap !== false) {
      const r0 = profile[0][0], r1 = profile[profile.length - 1][0];
      if (r1 > 1e-9) parts.push(buildCap(r1, profile[profile.length - 1][1], true, seg, phiStart, phiLength));
      if (r0 > 1e-9) parts.push(buildCap(r0, profile[0][1], false, seg, phiStart, phiLength));
    }
    return mergeGeometries(parts);
  }

  const parts: Geometry[] = [{
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    indices: new Uint32Array(idx),
  }];
  if (opts.cap !== false) {
    const r0 = profile[0][0], r1 = profile[profile.length - 1][0];
    if (r1 > 1e-9) parts.push(buildCap(r1, profile[profile.length - 1][1], true, seg, phiStart, phiLength));
    if (r0 > 1e-9) parts.push(buildCap(r0, profile[0][1], false, seg, phiStart, phiLength));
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
  const faces: Vec3[][] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]], b = pts[tris[i + 1]], c = pts[tris[i + 2]];
    faces.push([[a[0], a[1], zf], [b[0], b[1], zf], [c[0], c[1], zf]]);
    faces.push([[a[0], a[1], zb], [c[0], c[1], zb], [b[0], b[1], zb]]);
  }
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    faces.push([[a[0], a[1], zf], [a[0], a[1], zb], [b[0], b[1], zb], [b[0], b[1], zf]]);
  }
  return flatFaces(faces);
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

/** Bake a transform into a copy of a geometry (positions + normals). */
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
  return { positions, normals, indices: new Uint32Array(g.indices) };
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
  const idx: number[] = [];
  const ringCount = closed ? n + 1 : n;
  for (let r = 0; r < ringCount; r++) {
    const pi = r % n;
    const c = pts[pi], N = framesN[pi], B = framesB[pi];
    for (let j = 0; j < rad; j++) {
      const a = (j / rad) * TAU;
      const ca = Math.cos(a), sa = Math.sin(a);
      const nx = N[0] * ca + B[0] * sa;
      const ny = N[1] * ca + B[1] * sa;
      const nz = N[2] * ca + B[2] * sa;
      pos.push(c[0] + nx * radius, c[1] + ny * radius, c[2] + nz * radius);
      nor.push(nx, ny, nz);
    }
  }
  const segs = closed ? n : n - 1;
  for (let r = 0; r < segs; r++) {
    const r0 = r * rad;
    const r1 = ((r + 1) % ringCount) * rad;
    for (let j = 0; j < rad; j++) {
      const j1 = (j + 1) % rad;
      const a = r0 + j, b = r1 + j, c = r1 + j1, d = r0 + j1;
      pushTri(idx, pos, a, c, b);
      pushTri(idx, pos, a, d, c);
    }
  }
  if (!closed && opts.caps !== false) {
    const addCap = (ring: number, pointIndex: number, outward: 1 | -1): void => {
      const t = tangents[pointIndex];
      const c = pts[pointIndex];
      const base = pos.length / 3;
      pos.push(c[0], c[1], c[2]);
      nor.push(t[0] * outward, t[1] * outward, t[2] * outward);
      for (let j = 0; j < rad; j++) {
        const src = (ring * rad + j) * 3;
        pos.push(pos[src], pos[src + 1], pos[src + 2]);
        nor.push(t[0] * outward, t[1] * outward, t[2] * outward);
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
  for (const s of sections) {
    for (const [x, y] of s.points) pos.push(x, y, s.z);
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
      const i1 = (i + 1) % N;
      const a = s * N + i, b = s * N + i1, c = (s + 1) * N + i, d = (s + 1) * N + i1;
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
    side = flatGeometry(pos, idx);
  } else {
    side = {
      positions: new Float32Array(pos),
      normals: smoothNormals(pos, idx),
      indices: new Uint32Array(idx),
    };
  }
  const parts: Geometry[] = [side];
  if (opts.cap !== false) {
    const capPos: number[] = [];
    const capNor: number[] = [];
    const capIdx: number[] = [];
    const addCap = (section: LoftSection, front: boolean) => {
      const pts = cleanPolygon(section.points);
      const tris = triangulatePolygon(pts);
      const base = capPos.length / 3;
      for (const [x, y] of pts) {
        capPos.push(x, y, section.z);
        capNor.push(0, 0, front ? 1 : -1);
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
    });
  }
  return mergeGeometries(parts);
}
