// Lane A Wave 1 — deterministic mesh editing operations.
// Every function here is pure: it never mutates its input Geometry and returns a
// fresh Geometry (positions/normals/indices/uv, stale tangents dropped).

import type { Geometry } from "./geometry.ts";
import { ensureGeometryUv, smoothNormals } from "./geometry.ts";
import { boxUv, composeMatrix, normalMatrix, transformPoint, applyNormalMatrix } from "./core.ts";

export type GeometryAxis = "x" | "y" | "z";

const DEFAULT_EPS = 1e-5;

function axisIndex(axis: string, label: string): number {
  if (axis === "x") return 0;
  if (axis === "y") return 1;
  if (axis === "z") return 2;
  throw new Error(`${label}: axis must be "x", "y" or "z" (got ${JSON.stringify(axis)})`);
}

function assertFiniteNumber(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label}: expected a finite number`);
  return value;
}

function assertFiniteVec3(v: unknown, label: string): [number, number, number] {
  if (!Array.isArray(v) || v.length !== 3 || v.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
    throw new Error(`${label}: expected three finite numbers [x, y, z]`);
  }
  return [v[0], v[1], v[2]];
}

/** Empty geometry (valid, zero triangles). */
export function emptyGeometry(): Geometry {
  return {
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    indices: new Uint32Array(0),
    uv: new Float32Array(0),
  };
}

/** Deep copy with UVs guaranteed and stale tangents dropped. */
export function copyGeometry(g: Geometry): Geometry {
  const uv = ensureGeometryUv(g);
  return {
    positions: new Float32Array(g.positions),
    normals: new Float32Array(g.normals),
    indices: new Uint32Array(g.indices),
    uv: new Float32Array(uv),
  };
}

export interface RawGeometryData {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  indices: ArrayLike<number>;
  uv?: ArrayLike<number> | null;
}

/**
 * Validate, filter degenerate triangles, normalize normals, guarantee UVs and
 * optionally compact unused vertices into a fresh Geometry.
 */
export function buildGeometry(raw: RawGeometryData, compact = true): Geometry {
  const P = raw.positions;
  const N = raw.normals;
  const I = raw.indices;
  if (P.length % 3 !== 0) throw new Error("buildGeometry: positions length must be a multiple of 3");
  if (N.length !== P.length) throw new Error("buildGeometry: normals length must match positions");
  if (I.length % 3 !== 0) throw new Error("buildGeometry: indices length must be a multiple of 3");
  const vCount = P.length / 3;
  let uvSrc: ArrayLike<number>;
  if (raw.uv && raw.uv.length === vCount * 2) uvSrc = raw.uv;
  else {
    const gen = new Float32Array(vCount * 2);
    for (let i = 0; i < vCount; i++) {
      const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
      const nl = Math.hypot(nx, ny, nz);
      const inv = nl > 1e-12 ? 1 / nl : 0;
      const b = boxUv(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], nx * inv, ny * inv, nz * inv, 1);
      gen[i * 2] = b[0];
      gen[i * 2 + 1] = b[1];
    }
    uvSrc = gen;
  }
  for (let i = 0; i < P.length; i++) {
    if (!Number.isFinite(P[i])) throw new Error("buildGeometry: non-finite position");
  }
  const triOut: number[] = [];
  // Filter triangles: in-range indices, distinct vertices, non-degenerate area.
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (a === b || b === c || a === c) continue;
    if (!(a >= 0 && b >= 0 && c >= 0 && a < vCount && b < vCount && c < vCount)) {
      throw new Error("buildGeometry: index out of range");
    }
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const ux = P[b * 3] - ax, uy = P[b * 3 + 1] - ay, uz = P[b * 3 + 2] - az;
    const vx = P[c * 3] - ax, vy = P[c * 3 + 1] - ay, vz = P[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz <= 1e-18) continue;
    triOut.push(a, b, c);
  }
  if (triOut.length === 0) return emptyGeometry();

  let map: Uint32Array | null = null;
  let outV = 0;
  if (compact) {
    map = new Uint32Array(vCount).fill(0xffffffff);
    for (let i = 0; i < triOut.length; i++) {
      const v = triOut[i];
      if (map[v] === 0xffffffff) map[v] = outV++;
    }
  } else {
    outV = vCount;
  }
  const positions = new Float32Array(outV * 3);
  const normals = new Float32Array(outV * 3);
  const uv = new Float32Array(outV * 2);
  const indices = new Uint32Array(triOut.length);
  if (compact && map) {
    for (let i = 0; i < triOut.length; i++) indices[i] = map[triOut[i]];
    for (let v = 0; v < vCount; v++) {
      const dst = map[v];
      if (dst === 0xffffffff) continue;
      positions[dst * 3] = P[v * 3];
      positions[dst * 3 + 1] = P[v * 3 + 1];
      positions[dst * 3 + 2] = P[v * 3 + 2];
      const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-12 && Number.isFinite(nl)) {
        normals[dst * 3] = nx / nl;
        normals[dst * 3 + 1] = ny / nl;
        normals[dst * 3 + 2] = nz / nl;
      } else {
        normals[dst * 3 + 1] = 1;
      }
      const u = uvSrc[v * 2], vv = uvSrc[v * 2 + 1];
      uv[dst * 2] = Number.isFinite(u) ? u : 0;
      uv[dst * 2 + 1] = Number.isFinite(vv) ? vv : 0;
    }
  } else {
    for (let i = 0; i < triOut.length; i++) indices[i] = triOut[i];
    for (let v = 0; v < vCount; v++) {
      positions[v * 3] = P[v * 3];
      positions[v * 3 + 1] = P[v * 3 + 1];
      positions[v * 3 + 2] = P[v * 3 + 2];
      const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
      const nl = Math.hypot(nx, ny, nz);
      if (nl > 1e-12 && Number.isFinite(nl)) {
        normals[v * 3] = nx / nl;
        normals[v * 3 + 1] = ny / nl;
        normals[v * 3 + 2] = nz / nl;
      } else {
        normals[v * 3 + 1] = 1;
      }
      const u = uvSrc[v * 2], vv = uvSrc[v * 2 + 1];
      uv[v * 2] = Number.isFinite(u) ? u : 0;
      uv[v * 2 + 1] = Number.isFinite(vv) ? vv : 0;
    }
  }
  return { positions, normals, indices, uv };
}

export interface PositionClusters {
  count: number;
  /** Averaged position per cluster (3 floats each). */
  positions: Float32Array;
  /** Original vertex index -> cluster id. */
  ids: Uint32Array;
}

/** Deterministic spatial-hash clustering of vertices within `tolerance`. */
export function clusterPositions(positions: ArrayLike<number>, tolerance: number): PositionClusters {
  const vCount = positions.length / 3;
  const tol = Math.max(0, tolerance);
  const ids = new Uint32Array(vCount);
  const sums: number[] = [];
  const counts: number[] = [];
  const cell = tol > 0 ? tol : 0;
  const grid = new Map<string, number[]>();
  const exact = new Map<string, number>();
  for (let v = 0; v < vCount; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    let found = -1;
    if (tol > 0) {
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1 && found < 0; dx++) {
        for (let dy = -1; dy <= 1 && found < 0; dy++) {
          for (let dz = -1; dz <= 1 && found < 0; dz++) {
            const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
            if (!bucket) continue;
            for (let k = 0; k < bucket.length; k++) {
              const cid = bucket[k];
              const px = sums[cid * 3] / counts[cid];
              const py = sums[cid * 3 + 1] / counts[cid];
              const pz = sums[cid * 3 + 2] / counts[cid];
              if (Math.hypot(x - px, y - py, z - pz) <= tol) { found = cid; break; }
            }
          }
        }
      }
      if (found < 0) {
        found = counts.length;
        grid.set(`${cx},${cy},${cz}`, [found]);
        sums.push(0, 0, 0);
        counts.push(0);
      }
    } else {
      const key = `${x},${y},${z}`;
      const hit = exact.get(key);
      if (hit !== undefined) found = hit;
      else {
        found = counts.length;
        exact.set(key, found);
        sums.push(0, 0, 0);
        counts.push(0);
      }
    }
    ids[v] = found;
    sums[found * 3] += x;
    sums[found * 3 + 1] += y;
    sums[found * 3 + 2] += z;
    counts[found]++;
  }
  const count = counts.length;
  const out = new Float32Array(count * 3);
  for (let c = 0; c < count; c++) {
    out[c * 3] = sums[c * 3] / counts[c];
    out[c * 3 + 1] = sums[c * 3 + 1] / counts[c];
    out[c * 3 + 2] = sums[c * 3 + 2] / counts[c];
  }
  return { count, positions: out, ids };
}

// ---------------------------------------------------------------------------
// Mirror
// ---------------------------------------------------------------------------

export interface MirrorOptions {
  /** Weld vertices lying on the mirror plane so both halves join (default true). */
  merge?: boolean;
}

/**
 * Return the original geometry plus a mirrored copy across the coordinate plane
 * through the origin (`x = 0`, `y = 0` or `z = 0`). The mirrored half has
 * reversed winding and reflected normals so both halves stay outward-facing.
 * With `merge` (default true) vertices on the mirror plane are snapped to the
 * plane and shared (and faces lying entirely in the plane are removed so the
 * two halves form one shell).
 */
export function mirrorGeometry(g: Geometry, axis: GeometryAxis, opts: MirrorOptions = {}): Geometry {
  const k = axisIndex(axis, "mirrorGeometry");
  const merge = opts.merge !== false;
  const uv = ensureGeometryUv(g);
  const P = g.positions, N = g.normals, I = g.indices;
  const vCount = P.length / 3;
  const eps = DEFAULT_EPS;

  let hasOffPlane = false;
  for (let v = 0; v < vCount; v++) {
    if (Math.abs(P[v * 3 + k]) > eps) { hasOffPlane = true; break; }
  }
  const canMerge = merge && hasOffPlane;

  const outP: number[] = [];
  const outN: number[] = [];
  const outUv: number[] = [];
  // Original vertices first.
  for (let v = 0; v < vCount; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let n = [nx, ny, nz];
    if (canMerge && Math.abs(P[v * 3 + k]) <= eps) {
      const snapped = [x, y, z];
      snapped[k] = 0;
      if (k === 0) { snapped[0] = 0; } else if (k === 1) { snapped[1] = 0; } else { snapped[2] = 0; }
      outP.push(snapped[0], snapped[1], snapped[2]);
      // Symmetric normal across the plane: average of n and reflected n.
      n = [nx, ny, nz];
      n[k] = 0;
      const nl = Math.hypot(n[0], n[1], n[2]);
      if (nl > 1e-9) { n[0] /= nl; n[1] /= nl; n[2] /= nl; }
      else { n = k === 1 ? [1, 0, 0] : [0, 1, 0]; }
    } else {
      outP.push(x, y, z);
    }
    outN.push(n[0], n[1], n[2]);
    outUv.push(uv[v * 2], uv[v * 2 + 1]);
  }
  const mirrorMap = new Uint32Array(vCount);
  for (let v = 0; v < vCount; v++) {
    if (canMerge && Math.abs(P[v * 3 + k]) <= eps) {
      mirrorMap[v] = v;
      continue;
    }
    const idx = outP.length / 3;
    mirrorMap[v] = idx;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const mp = [x, y, z];
    mp[k] = -mp[k];
    outP.push(mp[0], mp[1], mp[2]);
    const mn = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
    mn[k] = -mn[k];
    const nl = Math.hypot(mn[0], mn[1], mn[2]);
    if (nl > 1e-9) { mn[0] /= nl; mn[1] /= nl; mn[2] /= nl; }
    else { mn[1] = 1; }
    outN.push(mn[0], mn[1], mn[2]);
    outUv.push(uv[v * 2], uv[v * 2 + 1]);
  }

  const outI: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const onPlane = canMerge &&
      Math.abs(P[a * 3 + k]) <= eps && Math.abs(P[b * 3 + k]) <= eps && Math.abs(P[c * 3 + k]) <= eps;
    if (onPlane) continue;
    outI.push(a, b, c);
    outI.push(mirrorMap[a], mirrorMap[c], mirrorMap[b]);
  }
  return buildGeometry({ positions: outP, normals: outN, indices: outI, uv: outUv }, true);
}

// ---------------------------------------------------------------------------
// Array
// ---------------------------------------------------------------------------

export interface ArrayOptions {
  /** Total number of copies including the original (integer >= 1). */
  count: number;
  /** Per-copy translation offset in metres (copy i is offset by offset * i). */
  offset?: [number, number, number];
  /** Per-copy Euler XYZ rotation in radians (copy i is rotated by rotation * i). */
  rotation?: [number, number, number];
  /** Per-copy scale multiplier (copy i is scaled by scale^i); must be positive. */
  scale?: number | [number, number, number];
}

/**
 * Repeat a geometry `count` times. Copy `i` (0 = original) gets translation
 * `offset * i`, Euler rotation `rotation * i` and scale `scale ^ i`.
 */
export function arrayGeometry(g: Geometry, opts: ArrayOptions): Geometry {
  if (!opts || typeof opts !== "object") throw new Error("arrayGeometry: expected options { count, ... }");
  const count = opts.count;
  if (!Number.isInteger(count) || count < 1) throw new Error("arrayGeometry: count must be an integer >= 1");
  if (count > 10000) throw new Error("arrayGeometry: count is capped at 10000");
  const offset = assertFiniteVec3(opts.offset ?? [0, 0, 0], "arrayGeometry.offset");
  const rotation = assertFiniteVec3(opts.rotation ?? [0, 0, 0], "arrayGeometry.rotation");
  let scaleBase: [number, number, number];
  if (opts.scale === undefined) scaleBase = [1, 1, 1];
  else if (typeof opts.scale === "number") {
    const s = assertFiniteNumber(opts.scale, "arrayGeometry.scale");
    if (!(s > 0)) throw new Error("arrayGeometry: scale must be positive");
    scaleBase = [s, s, s];
  } else {
    scaleBase = assertFiniteVec3(opts.scale, "arrayGeometry.scale");
    if (scaleBase.some((s) => !(s > 0))) throw new Error("arrayGeometry: scale must be positive");
  }
  if (count === 1) return copyGeometry(g);
  const uv = ensureGeometryUv(g);
  const vCount = g.positions.length / 3;
  const triCount = g.indices.length / 3;
  const totalV = vCount * count;
  const totalI = triCount * 3 * count;
  const outP = new Float32Array(totalV * 3);
  const outN = new Float32Array(totalV * 3);
  const outUv = new Float32Array(totalV * 2);
  const outI = new Uint32Array(totalI);
  for (let c = 0; c < count; c++) {
    const pos: [number, number, number] = [offset[0] * c, offset[1] * c, offset[2] * c];
    const rot: [number, number, number] = [rotation[0] * c, rotation[1] * c, rotation[2] * c];
    const sc: [number, number, number] = [
      Math.pow(scaleBase[0], c),
      Math.pow(scaleBase[1], c),
      Math.pow(scaleBase[2], c),
    ];
    const m = composeMatrix({ pos, rot, scale: sc });
    const nm = normalMatrix(m);
    const vOff = c * vCount;
    for (let v = 0; v < vCount; v++) {
      const p = transformPoint(m, [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2]]);
      outP[(vOff + v) * 3] = p[0];
      outP[(vOff + v) * 3 + 1] = p[1];
      outP[(vOff + v) * 3 + 2] = p[2];
      const n = applyNormalMatrix(nm, [g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]]);
      outN[(vOff + v) * 3] = n[0];
      outN[(vOff + v) * 3 + 1] = n[1];
      outN[(vOff + v) * 3 + 2] = n[2];
      outUv[(vOff + v) * 2] = uv[v * 2];
      outUv[(vOff + v) * 2 + 1] = uv[v * 2 + 1];
    }
    const iOff = c * triCount * 3;
    for (let i = 0; i < triCount * 3; i++) outI[iOff + i] = g.indices[i] + vOff;
  }
  return buildGeometry({ positions: outP, normals: outN, indices: outI, uv: outUv }, false);
}

// ---------------------------------------------------------------------------
// Solidify
// ---------------------------------------------------------------------------

/**
 * Give a surface thickness by offsetting an outer shell (+thickness/2 along
 * averaged vertex normals) and an inner shell (-thickness/2, reversed winding)
 * and stitching every boundary edge with rim faces. Works on open sheets and
 * closed solids (turning a solid into a hollow shell).
 */
export function solidifyGeometry(g: Geometry, thickness: number): Geometry {
  const t = assertFiniteNumber(thickness, "solidifyGeometry thickness");
  if (!(t > 0)) throw new Error("solidifyGeometry: thickness must be positive");
  const uv = ensureGeometryUv(g);
  const P = g.positions, N = g.normals, I = g.indices;
  const vCount = P.length / 3;
  if (vCount === 0 || I.length === 0) return emptyGeometry();
  const half = t / 2;

  // Offset direction per unique position: normalized sum of incident normals.
  const clusters = clusterPositions(P, 1e-5);
  const acc = new Float64Array(clusters.count * 3);
  for (let v = 0; v < vCount; v++) {
    const c = clusters.ids[v];
    let nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-12) { nx /= nl; ny /= nl; nz /= nl; } else { nx = 0; ny = 1; nz = 0; }
    acc[c * 3] += nx; acc[c * 3 + 1] += ny; acc[c * 3 + 2] += nz;
  }
  const dirs = new Float64Array(clusters.count * 3);
  for (let c = 0; c < clusters.count; c++) {
    let x = acc[c * 3], y = acc[c * 3 + 1], z = acc[c * 3 + 2];
    const l = Math.hypot(x, y, z);
    if (l > 1e-9) { x /= l; y /= l; z /= l; } else { x = 0; y = 1; z = 0; }
    dirs[c * 3] = x; dirs[c * 3 + 1] = y; dirs[c * 3 + 2] = z;
  }

  const outP: number[] = [];
  const outN: number[] = [];
  const outUv: number[] = [];
  // Outer shell vertices [0..vCount), inner shell [vCount..2*vCount).
  for (let v = 0; v < vCount; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz);
    const unx = nl > 1e-12 ? nx / nl : 0;
    const uny = nl > 1e-12 ? ny / nl : 1;
    const unz = nl > 1e-12 ? nz / nl : 0;
    const d = clusters.ids[v];
    const dx = dirs[d * 3], dy = dirs[d * 3 + 1], dz = dirs[d * 3 + 2];
    const u = uv[v * 2], vv = uv[v * 2 + 1];
    outP.push(px + dx * half, py + dy * half, pz + dz * half);
    outN.push(unx, uny, unz);
    outUv.push(u, vv);
  }
  for (let v = 0; v < vCount; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const nl = Math.hypot(nx, ny, nz);
    const unx = nl > 1e-12 ? nx / nl : 0;
    const uny = nl > 1e-12 ? ny / nl : 1;
    const unz = nl > 1e-12 ? nz / nl : 0;
    const d = clusters.ids[v];
    const dx = dirs[d * 3], dy = dirs[d * 3 + 1], dz = dirs[d * 3 + 2];
    const u = uv[v * 2], vv = uv[v * 2 + 1];
    outP.push(px - dx * half, py - dy * half, pz - dz * half);
    outN.push(-unx, -uny, -unz);
    outUv.push(u, vv);
  }
  const outI: number[] = [];
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i], b = I[i + 1], c = I[i + 2];
    outI.push(a, b, c);
    outI.push(vCount + a, vCount + c, vCount + b);
  }

  // Boundary edges found on position-welded topology.
  interface EdgeRec { count: number; a: number; b: number; }
  const edges = new Map<string, EdgeRec>();
  const pw = (v: number) => clusters.ids[v];
  const addEdge = (a: number, b: number): void => {
    const pa = pw(a), pb = pw(b);
    if (pa === pb) return;
    const key = pa < pb ? `${pa},${pb}` : `${pb},${pa}`;
    const rec = edges.get(key);
    if (rec) { rec.count++; return; }
    edges.set(key, { count: 1, a, b });
  };
  for (let i = 0; i < I.length; i += 3) {
    const a = I[i], b = I[i + 1], c = I[i + 2];
    addEdge(a, b); addEdge(b, c); addEdge(c, a);
  }
  for (const rec of edges.values()) {
    if (rec.count !== 1) continue;
    const a = rec.a, b = rec.b;
    const oa = [outP[a * 3], outP[a * 3 + 1], outP[a * 3 + 2]];
    const ob = [outP[b * 3], outP[b * 3 + 1], outP[b * 3 + 2]];
    const ia = vCount + a, ib = vCount + b;
    const ina = [outP[ia * 3], outP[ia * 3 + 1], outP[ia * 3 + 2]];
    const inb = [outP[ib * 3], outP[ib * 3 + 1], outP[ib * 3 + 2]];
    const tris: Array<[number[], number[], number[]]> = [
      [oa, ina, inb],
      [oa, inb, ob],
    ];
    for (const [p0, p1, p2] of tris) {
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl <= 1e-12) continue;
      const fn = [nx / nl, ny / nl, nz / nl];
      for (const p of [p0, p1, p2]) {
        outP.push(p[0], p[1], p[2]);
        outN.push(fn[0], fn[1], fn[2]);
        const bu = boxUv(p[0], p[1], p[2], fn[0], fn[1], fn[2], 1);
        outUv.push(bu[0], bu[1]);
        outI.push(outP.length / 3 - 1);
      }
    }
  }
  return buildGeometry({ positions: outP, normals: outN, indices: outI, uv: outUv }, true);
}

// ---------------------------------------------------------------------------
// Weld
// ---------------------------------------------------------------------------

/**
 * Merge vertices closer than `tolerance` (default 1e-5 m), drop degenerate
 * triangles and recompute area-weighted smooth normals on the welded topology.
 * Keeps the first UV of each merged cluster.
 */
export function weldGeometry(g: Geometry, tolerance = DEFAULT_EPS): Geometry {
  const tol = assertFiniteNumber(tolerance, "weldGeometry tolerance");
  if (tol < 0) throw new Error("weldGeometry: tolerance must be >= 0");
  const uv = ensureGeometryUv(g);
  const P = g.positions, I = g.indices;
  const vCount = P.length / 3;
  if (vCount === 0) return emptyGeometry();
  const clusters = clusterPositions(P, tol);
  const firstUv = new Float32Array(clusters.count * 2);
  const seen = new Uint8Array(clusters.count);
  for (let v = 0; v < vCount; v++) {
    const c = clusters.ids[v];
    if (!seen[c]) {
      seen[c] = 1;
      firstUv[c * 2] = uv[v * 2];
      firstUv[c * 2 + 1] = uv[v * 2 + 1];
    }
  }
  const outI: number[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = clusters.ids[I[t]], b = clusters.ids[I[t + 1]], c = clusters.ids[I[t + 2]];
    if (a === b || b === c || a === c) continue;
    outI.push(a, b, c);
  }
  if (outI.length === 0) return emptyGeometry();
  const indices = new Uint32Array(outI);
  // Filter zero-area triangles before normals.
  const tmp = buildGeometry({ positions: clusters.positions, normals: new Float32Array(clusters.count * 3).fill(0), indices, uv: firstUv }, true);
  if (tmp.indices.length === 0) return emptyGeometry();
  // buildGeometry regenerates missing normals as fallback; recompute smooth ones on its compact topology.
  const normals = smoothNormals(tmp.positions, tmp.indices);
  return {
    positions: tmp.positions,
    normals,
    indices: tmp.indices,
    uv: tmp.uv ? new Float32Array(tmp.uv) : new Float32Array(tmp.positions.length / 3 * 2),
  };
}

// ---------------------------------------------------------------------------
// Subdivide
// ---------------------------------------------------------------------------

export interface SubdivideOptions {
  /** true (default) = Catmull-Clark smoothing; false = linear midpoint split. */
  smooth?: boolean;
}

interface PolyMesh {
  pos: number[];
  faces: number[][];
  faceUvs: Array<Array<[number, number]>>;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a},${b}` : `${b},${a}`;
}

function catmullClarkStep(mesh: PolyMesh): PolyMesh {
  const P = mesh.pos;
  const F = mesh.faces;
  const FUV = mesh.faceUvs;
  const nV = P.length / 3;
  const nF = F.length;

  const facePts = new Float64Array(nF * 3);
  const faceUvAvg = new Float64Array(nF * 2);
  for (let f = 0; f < nF; f++) {
    const face = F[f];
    let sx = 0, sy = 0, sz = 0, su = 0, sv = 0;
    for (let i = 0; i < face.length; i++) {
      const v = face[i];
      sx += P[v * 3]; sy += P[v * 3 + 1]; sz += P[v * 3 + 2];
      su += FUV[f][i][0]; sv += FUV[f][i][1];
    }
    const inv = 1 / face.length;
    facePts[f * 3] = sx * inv; facePts[f * 3 + 1] = sy * inv; facePts[f * 3 + 2] = sz * inv;
    faceUvAvg[f * 2] = su * inv; faceUvAvg[f * 2 + 1] = sv * inv;
  }

  interface EdgeRec { a: number; b: number; faces: number[]; pointId: number; }
  const edges = new Map<string, EdgeRec>();
  for (let f = 0; f < nF; f++) {
    const face = F[f];
    const n = face.length;
    for (let i = 0; i < n; i++) {
      const a = face[i], b = face[(i + 1) % n];
      const key = edgeKey(a, b);
      let rec = edges.get(key);
      if (!rec) {
        rec = { a: Math.min(a, b), b: Math.max(a, b), faces: [], pointId: -1 };
        edges.set(key, rec);
      }
      rec.faces.push(f);
    }
  }

  const nE = edges.size;
  const edgePts = new Float64Array(nE * 3);
  let ei = 0;
  for (const rec of edges.values()) {
    rec.pointId = nV + ei;
    const a = rec.a, b = rec.b;
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    if (rec.faces.length === 2) {
      const f0 = rec.faces[0], f1 = rec.faces[1];
      edgePts[ei * 3] = (ax + bx + facePts[f0 * 3] + facePts[f1 * 3]) / 4;
      edgePts[ei * 3 + 1] = (ay + by + facePts[f0 * 3 + 1] + facePts[f1 * 3 + 1]) / 4;
      edgePts[ei * 3 + 2] = (az + bz + facePts[f0 * 3 + 2] + facePts[f1 * 3 + 2]) / 4;
    } else {
      edgePts[ei * 3] = (ax + bx) / 2;
      edgePts[ei * 3 + 1] = (ay + by) / 2;
      edgePts[ei * 3 + 2] = (az + bz) / 2;
    }
    ei++;
  }

  // Vertex rule accumulators.
  const faceSum = new Float64Array(nV * 3);
  const faceCnt = new Uint32Array(nV);
  const edgeMidSum = new Float64Array(nV * 3);
  const edgeCnt = new Uint32Array(nV);
  const bndSum = new Float64Array(nV * 3);
  const bndCnt = new Uint32Array(nV);
  for (let f = 0; f < nF; f++) {
    const face = F[f];
    for (let i = 0; i < face.length; i++) {
      const v = face[i];
      faceSum[v * 3] += facePts[f * 3];
      faceSum[v * 3 + 1] += facePts[f * 3 + 1];
      faceSum[v * 3 + 2] += facePts[f * 3 + 2];
      faceCnt[v]++;
    }
  }
  for (const rec of edges.values()) {
    const a = rec.a, b = rec.b;
    const mx = (P[a * 3] + P[b * 3]) / 2;
    const my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
    const mz = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
    edgeMidSum[a * 3] += mx; edgeMidSum[a * 3 + 1] += my; edgeMidSum[a * 3 + 2] += mz;
    edgeMidSum[b * 3] += mx; edgeMidSum[b * 3 + 1] += my; edgeMidSum[b * 3 + 2] += mz;
    edgeCnt[a]++; edgeCnt[b]++;
    if (rec.faces.length === 1) {
      bndSum[a * 3] += P[b * 3]; bndSum[a * 3 + 1] += P[b * 3 + 1]; bndSum[a * 3 + 2] += P[b * 3 + 2];
      bndSum[b * 3] += P[a * 3]; bndSum[b * 3 + 1] += P[a * 3 + 1]; bndSum[b * 3 + 2] += P[a * 3 + 2];
      bndCnt[a]++; bndCnt[b]++;
    }
  }

  const newPos = new Array<number>((nV + nE + nF) * 3).fill(0);
  for (let v = 0; v < nV; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    let x = px, y = py, z = pz;
    if (bndCnt[v] > 0) {
      const denom = 6 + bndCnt[v];
      x = (6 * px + bndSum[v * 3]) / denom;
      y = (6 * py + bndSum[v * 3 + 1]) / denom;
      z = (6 * pz + bndSum[v * 3 + 2]) / denom;
    } else if (edgeCnt[v] >= 3) {
      const n = edgeCnt[v];
      const fc = faceCnt[v] || n;
      const fx = faceSum[v * 3] / fc, fy = faceSum[v * 3 + 1] / fc, fz = faceSum[v * 3 + 2] / fc;
      const rx = edgeMidSum[v * 3] / n, ry = edgeMidSum[v * 3 + 1] / n, rz = edgeMidSum[v * 3 + 2] / n;
      x = (fx + 2 * rx + (n - 3) * px) / n;
      y = (fy + 2 * ry + (n - 3) * py) / n;
      z = (fz + 2 * rz + (n - 3) * pz) / n;
    }
    newPos[v * 3] = x; newPos[v * 3 + 1] = y; newPos[v * 3 + 2] = z;
  }
  for (let i = 0; i < nE * 3; i++) newPos[(nV * 3) + i] = edgePts[i];
  for (let f = 0; f < nF; f++) {
    const base = (nV + nE + f) * 3;
    newPos[base] = facePts[f * 3];
    newPos[base + 1] = facePts[f * 3 + 1];
    newPos[base + 2] = facePts[f * 3 + 2];
  }

  const newFaces: number[][] = [];
  const newFaceUvs: Array<Array<[number, number]>> = [];
  for (let f = 0; f < nF; f++) {
    const face = F[f];
    const uvs = FUV[f];
    const n = face.length;
    const fpId = nV + nE + f;
    const fuv: [number, number] = [faceUvAvg[f * 2], faceUvAvg[f * 2 + 1]];
    for (let i = 0; i < n; i++) {
      const vi = face[i];
      const vNext = face[(i + 1) % n];
      const vPrev = face[(i - 1 + n) % n];
      const eNext = edges.get(edgeKey(vi, vNext))!;
      const ePrev = edges.get(edgeKey(vPrev, vi))!;
      newFaces.push([vi, eNext.pointId, fpId, ePrev.pointId]);
      const uvI = uvs[i];
      const uvNext = uvs[(i + 1) % n];
      const uvPrev = uvs[(i - 1 + n) % n];
      newFaceUvs.push([
        [uvI[0], uvI[1]],
        [(uvI[0] + uvNext[0]) / 2, (uvI[1] + uvNext[1]) / 2],
        [fuv[0], fuv[1]],
        [(uvPrev[0] + uvI[0]) / 2, (uvPrev[1] + uvI[1]) / 2],
      ]);
    }
  }
  return { pos: newPos, faces: newFaces, faceUvs: newFaceUvs };
}

function polyMeshToGeometry(mesh: PolyMesh): Geometry {
  const triIds: number[] = [];
  const cornerUv: number[] = [];
  for (let f = 0; f < mesh.faces.length; f++) {
    const face = mesh.faces[f];
    const uvs = mesh.faceUvs[f];
    for (let i = 1; i < face.length - 1; i++) {
      triIds.push(face[0], face[i], face[i + 1]);
      cornerUv.push(
        uvs[0][0], uvs[0][1],
        uvs[i][0], uvs[i][1],
        uvs[i + 1][0], uvs[i + 1][1],
      );
    }
  }
  if (triIds.length === 0) return emptyGeometry();
  const posArr = new Float32Array(mesh.pos);
  const idxArr = new Uint32Array(triIds);
  const normals = smoothNormals(posArr, idxArr);
  const count = triIds.length;
  const P = new Float32Array(count * 3);
  const N = new Float32Array(count * 3);
  const UV = new Float32Array(count * 2);
  const I = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const v = triIds[i];
    P[i * 3] = mesh.pos[v * 3];
    P[i * 3 + 1] = mesh.pos[v * 3 + 1];
    P[i * 3 + 2] = mesh.pos[v * 3 + 2];
    N[i * 3] = normals[v * 3];
    N[i * 3 + 1] = normals[v * 3 + 1];
    N[i * 3 + 2] = normals[v * 3 + 2];
    UV[i * 2] = cornerUv[i * 2];
    UV[i * 2 + 1] = cornerUv[i * 2 + 1];
    I[i] = i;
  }
  return buildGeometry({ positions: P, normals: N, indices: I, uv: UV }, true);
}

function linearSubdivideOnce(g: Geometry): Geometry {
  const uv = ensureGeometryUv(g);
  const P = g.positions, N = g.normals, I = g.indices;
  const outP: number[] = [];
  const outN: number[] = [];
  const outUv: number[] = [];
  const outI: number[] = [];
  const pushVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    u: number, v: number,
  ): number => {
    const id = outP.length / 3;
    outP.push(x, y, z);
    const nl = Math.hypot(nx, ny, nz);
    if (nl > 1e-12) outN.push(nx / nl, ny / nl, nz / nl);
    else outN.push(0, 1, 0);
    outUv.push(u, v);
    return id;
  };
  for (let t = 0; t < I.length; t += 3) {
    const ia = I[t], ib = I[t + 1], ic = I[t + 2];
    const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
    const bx = P[ib * 3], by = P[ib * 3 + 1], bz = P[ib * 3 + 2];
    const cx = P[ic * 3], cy = P[ic * 3 + 1], cz = P[ic * 3 + 2];
    const nax = N[ia * 3], nay = N[ia * 3 + 1], naz = N[ia * 3 + 2];
    const nbx = N[ib * 3], nby = N[ib * 3 + 1], nbz = N[ib * 3 + 2];
    const ncx = N[ic * 3], ncy = N[ic * 3 + 1], ncz = N[ic * 3 + 2];
    const uax = uv[ia * 2], uay = uv[ia * 2 + 1];
    const ubx = uv[ib * 2], uby = uv[ib * 2 + 1];
    const ucx = uv[ic * 2], ucy = uv[ic * 2 + 1];
    const abx = (ax + bx) / 2, aby = (ay + by) / 2, abz = (az + bz) / 2;
    const bcx = (bx + cx) / 2, bcy = (by + cy) / 2, bcz = (bz + cz) / 2;
    const cax = (cx + ax) / 2, cay = (cy + ay) / 2, caz = (cz + az) / 2;
    const nAB = [nax + nbx, nay + nby, naz + nbz];
    const nBC = [nbx + ncx, nby + ncy, nbz + ncz];
    const nCA = [ncx + nax, ncy + nay, ncz + naz];
    const uAB = [(uax + ubx) / 2, (uay + uby) / 2];
    const uBC = [(ubx + ucx) / 2, (uby + ucy) / 2];
    const uCA = [(ucx + uax) / 2, (ucy + uay) / 2];
    const a = pushVert(ax, ay, az, nax, nay, naz, uax, uay);
    const b = pushVert(bx, by, bz, nbx, nby, nbz, ubx, uby);
    const c = pushVert(cx, cy, cz, ncx, ncy, ncz, ucx, ucy);
    const ab = pushVert(abx, aby, abz, nAB[0], nAB[1], nAB[2], uAB[0], uAB[1]);
    const bc = pushVert(bcx, bcy, bcz, nBC[0], nBC[1], nBC[2], uBC[0], uBC[1]);
    const ca = pushVert(cax, cay, caz, nCA[0], nCA[1], nCA[2], uCA[0], uCA[1]);
    outI.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return buildGeometry({ positions: outP, normals: outN, indices: outI, uv: outUv }, false);
}

/**
 * Subdivide geometry. With `smooth: true` (default) applies Catmull-Clark
 * subdivision (one level turns each triangle into 3 quads = 6 triangles);
 * with `smooth: false` applies linear midpoint splitting (each triangle -> 4
 * triangles, interpolating positions/normals/UVs). `levels` is 0..4.
 */
export function subdivideGeometry(g: Geometry, levels = 1, opts: SubdivideOptions = {}): Geometry {
  if (!Number.isInteger(levels) || levels < 0 || levels > 4) {
    throw new Error("subdivideGeometry: levels must be an integer between 0 and 4");
  }
  const smooth = opts.smooth !== false;
  if (levels === 0) return copyGeometry(g);
  if (!smooth) {
    let cur = copyGeometry(g);
    for (let l = 0; l < levels; l++) {
      if (cur.indices.length / 3 * 4 > 1_500_000) throw new Error("subdivideGeometry: result exceeds 1.5M triangles");
      cur = linearSubdivideOnce(cur);
    }
    return cur;
  }
  const uv = ensureGeometryUv(g);
  const P = g.positions, I = g.indices;
  const clusters = clusterPositions(P, 1e-5);
  const mesh: PolyMesh = { pos: Array.from(clusters.positions), faces: [], faceUvs: [] };
  for (let t = 0; t < I.length; t += 3) {
    const ia = I[t], ib = I[t + 1], ic = I[t + 2];
    const a = clusters.ids[ia], b = clusters.ids[ib], c = clusters.ids[ic];
    if (a === b || b === c || a === c) continue;
    mesh.faces.push([a, b, c]);
    mesh.faceUvs.push([
      [uv[ia * 2], uv[ia * 2 + 1]],
      [uv[ib * 2], uv[ib * 2 + 1]],
      [uv[ic * 2], uv[ic * 2 + 1]],
    ]);
  }
  if (mesh.faces.length === 0) return emptyGeometry();
  for (let l = 0; l < levels; l++) {
    if (mesh.faces.length * 6 > 1_500_000) throw new Error("subdivideGeometry: result exceeds 1.5M triangles");
    mesh = catmullClarkStep(mesh);
  }
  return polyMeshToGeometry(mesh);
}

// ---------------------------------------------------------------------------
// Decimate (vertex clustering)
// ---------------------------------------------------------------------------

export interface DecimateOptions {
  /** Target fraction of triangles kept, in (0, 1]. Default 0.5. */
  ratio?: number;
  /** Absolute target triangle count (takes precedence over ratio). */
  targetTriangles?: number;
}

interface DecimateResult {
  geometry: Geometry;
  triangles: number;
}

function decimateAtResolution(g: Geometry, uv: ArrayLike<number>, res: number): DecimateResult {
  const P = g.positions, I = g.indices;
  const vCount = P.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < vCount; v++) {
    for (let k = 0; k < 3; k++) {
      const c = P[v * 3 + k];
      if (c < min[k]) min[k] = c;
      if (c > max[k]) max[k] = c;
    }
  }
  let span = 0;
  for (let k = 0; k < 3; k++) span = Math.max(span, max[k] - min[k]);
  if (!(span > 1e-12)) return { geometry: emptyGeometry(), triangles: 0 };
  const cell = span / res;
  const cellMap = new Map<string, number>();
  const ids = new Uint32Array(vCount);
  const sumsP: number[] = [];
  const sumsUv: number[] = [];
  const counts: number[] = [];
  for (let v = 0; v < vCount; v++) {
    const ix = Math.min(res - 1, Math.max(0, Math.floor((P[v * 3] - min[0]) / cell)));
    const iy = Math.min(res - 1, Math.max(0, Math.floor((P[v * 3 + 1] - min[1]) / cell)));
    const iz = Math.min(res - 1, Math.max(0, Math.floor((P[v * 3 + 2] - min[2]) / cell)));
    const key = `${ix},${iy},${iz}`;
    let cid = cellMap.get(key);
    if (cid === undefined) {
      cid = counts.length;
      cellMap.set(key, cid);
      sumsP.push(0, 0, 0);
      sumsUv.push(0, 0);
      counts.push(0);
    }
    ids[v] = cid;
    sumsP[cid * 3] += P[v * 3];
    sumsP[cid * 3 + 1] += P[v * 3 + 1];
    sumsP[cid * 3 + 2] += P[v * 3 + 2];
    sumsUv[cid * 2] += uv[v * 2];
    sumsUv[cid * 2 + 1] += uv[v * 2 + 1];
    counts[cid]++;
  }
  const cCount = counts.length;
  const cPos = new Float32Array(cCount * 3);
  const cUv = new Float32Array(cCount * 2);
  for (let c = 0; c < cCount; c++) {
    cPos[c * 3] = sumsP[c * 3] / counts[c];
    cPos[c * 3 + 1] = sumsP[c * 3 + 1] / counts[c];
    cPos[c * 3 + 2] = sumsP[c * 3 + 2] / counts[c];
    cUv[c * 2] = sumsUv[c * 2] / counts[c];
    cUv[c * 2 + 1] = sumsUv[c * 2 + 1] / counts[c];
  }
  const outI: number[] = [];
  const seenTri = new Set<string>();
  for (let t = 0; t < I.length; t += 3) {
    const a = ids[I[t]], b = ids[I[t + 1]], c = ids[I[t + 2]];
    if (a === b || b === c || a === c) continue;
    const ax = cPos[a * 3], ay = cPos[a * 3 + 1], az = cPos[a * 3 + 2];
    const ux = cPos[b * 3] - ax, uy = cPos[b * 3 + 1] - ay, uz = cPos[b * 3 + 2] - az;
    const vx = cPos[c * 3] - ax, vy = cPos[c * 3 + 1] - ay, vz = cPos[c * 3 + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz <= 1e-18) continue;
    const sorted = [a, b, c].sort((x, y) => x - y).join(",");
    if (seenTri.has(sorted)) continue;
    seenTri.add(sorted);
    outI.push(a, b, c);
  }
  if (outI.length === 0) return { geometry: emptyGeometry(), triangles: 0 };
  const idxArr = new Uint32Array(outI);
  const normals = smoothNormals(cPos, idxArr);
  const geo = buildGeometry({ positions: cPos, normals, indices: idxArr, uv: cUv }, true);
  return { geometry: geo, triangles: geo.indices.length / 3 };
}

/**
 * Deterministic vertex-clustering decimation. Chooses the finest grid whose
 * result is at or below `targetTriangles` (or `ratio * triangleCount`) and
 * recomputes smooth normals; if the mesh is too small to simplify, returns an
 * unchanged copy. UVs are averaged per cluster; bounds shrink by at most one
 * grid cell.
 */
export function decimateGeometry(g: Geometry, opts: DecimateOptions = {}): Geometry {
  const triCount = g.indices.length / 3;
  if (triCount === 0) return emptyGeometry();
  let target: number;
  if (opts.targetTriangles !== undefined) {
    const tt = opts.targetTriangles;
    if (typeof tt !== "number" || !Number.isFinite(tt) || tt < 1) {
      throw new Error("decimateGeometry: targetTriangles must be a finite number >= 1");
    }
    target = Math.max(1, Math.floor(tt));
  } else {
    const ratio = opts.ratio ?? 0.5;
    if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) {
      throw new Error("decimateGeometry: ratio must be in (0, 1]");
    }
    target = Math.max(1, Math.round(triCount * ratio));
  }
  if (target >= triCount) return copyGeometry(g);
  const uv = ensureGeometryUv(g);
  const resolutions = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
  let best: DecimateResult | null = null;
  let bestRes = 0;
  let fallback: DecimateResult | null = null;
  for (const res of resolutions) {
    const result = decimateAtResolution(g, uv, res);
    if (result.triangles === 0) continue;
    if (!fallback || result.triangles < fallback.triangles) fallback = result;
    if (result.triangles <= target) {
      if (!best || result.triangles > best.triangles || (result.triangles === best.triangles && res > bestRes)) {
        best = result;
        bestRes = res;
      }
    }
  }
  if (best) return best.geometry;
  if (fallback && fallback.triangles < triCount) return fallback.geometry;
  return copyGeometry(g);
}

// ---------------------------------------------------------------------------
// Boolean (BSP CSG solid booleans)
// ---------------------------------------------------------------------------

export type BooleanOp = "union" | "difference" | "intersect";

interface CsgVertex { x: number; y: number; z: number; u: number; v: number; }
interface CsgPlane { nx: number; ny: number; nz: number; w: number; }
interface CsgPolygon { verts: CsgVertex[]; plane: CsgPlane; }
interface BspNode {
  plane: CsgPlane | null;
  front: BspNode | null;
  back: BspNode | null;
  polygons: CsgPolygon[];
}

const CSG_EPS = 1e-5;
const CSG_COPLANAR = 0;
const CSG_FRONT = 1;
const CSG_BACK = 2;

function makeNode(): BspNode {
  return { plane: null, front: null, back: null, polygons: [] };
}

function flipPlane(p: CsgPlane): CsgPlane {
  return { nx: -p.nx, ny: -p.ny, nz: -p.nz, w: -p.w };
}

function geometryToPolys(g: Geometry): CsgPolygon[] {
  const uv = ensureGeometryUv(g);
  const P = g.positions, I = g.indices;
  const polys: CsgPolygon[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl <= 1e-12) continue;
    nx /= nl; ny /= nl; nz /= nl;
    const plane: CsgPlane = { nx, ny, nz, w: nx * ax + ny * ay + nz * az };
    polys.push({
      plane,
      verts: [
        { x: ax, y: ay, z: az, u: uv[a * 2], v: uv[a * 2 + 1] },
        { x: bx, y: by, z: bz, u: uv[b * 2], v: uv[b * 2 + 1] },
        { x: cx, y: cy, z: cz, u: uv[c * 2], v: uv[c * 2 + 1] },
      ],
    });
  }
  return polys;
}

function splitPolygon(
  plane: CsgPlane,
  poly: CsgPolygon,
  coplanarFront: CsgPolygon[],
  coplanarBack: CsgPolygon[],
  front: CsgPolygon[],
  back: CsgPolygon[],
): void {
  const verts = poly.verts;
  const types: number[] = new Array(verts.length);
  let polygonType = 0;
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i];
    const t = plane.nx * v.x + plane.ny * v.y + plane.nz * v.z - plane.w;
    const type = t < -CSG_EPS ? CSG_BACK : t > CSG_EPS ? CSG_FRONT : CSG_COPLANAR;
    types[i] = type;
    polygonType |= type;
  }
  if (polygonType === CSG_COPLANAR) {
    const dotN = plane.nx * poly.plane.nx + plane.ny * poly.plane.ny + plane.nz * poly.plane.nz;
    if (dotN > 0) coplanarFront.push(poly);
    else coplanarBack.push(poly);
    return;
  }
  if (polygonType === CSG_FRONT) { front.push(poly); return; }
  if (polygonType === CSG_BACK) { back.push(poly); return; }
  const f: CsgVertex[] = [];
  const b: CsgVertex[] = [];
  for (let i = 0; i < verts.length; i++) {
    const j = (i + 1) % verts.length;
    const ti = types[i], tj = types[j];
    const vi = verts[i], vj = verts[j];
    if (ti !== CSG_BACK) f.push(vi);
    if (ti !== CSG_FRONT) b.push(vi);
    if ((ti | tj) === (CSG_FRONT | CSG_BACK)) {
      const denom = plane.nx * (vj.x - vi.x) + plane.ny * (vj.y - vi.y) + plane.nz * (vj.z - vi.z);
      if (Math.abs(denom) > 1e-15) {
        const t = (plane.w - (plane.nx * vi.x + plane.ny * vi.y + plane.nz * vi.z)) / denom;
        const nv: CsgVertex = {
          x: vi.x + (vj.x - vi.x) * t,
          y: vi.y + (vj.y - vi.y) * t,
          z: vi.z + (vj.z - vi.z) * t,
          u: vi.u + (vj.u - vi.u) * t,
          v: vi.v + (vj.v - vi.v) * t,
        };
        f.push(nv);
        b.push(nv);
      }
    }
  }
  if (f.length >= 3) front.push({ verts: f, plane: poly.plane });
  if (b.length >= 3) back.push({ verts: b, plane: poly.plane });
}

function buildNode(node: BspNode, polygons: CsgPolygon[]): void {
  if (polygons.length === 0) return;
  if (!node.plane) node.plane = polygons[0].plane;
  const front: CsgPolygon[] = [];
  const back: CsgPolygon[] = [];
  for (const poly of polygons) {
    splitPolygon(node.plane, poly, node.polygons, node.polygons, front, back);
  }
  if (front.length > 0) {
    if (!node.front) node.front = makeNode();
    buildNode(node.front, front);
  }
  if (back.length > 0) {
    if (!node.back) node.back = makeNode();
    buildNode(node.back, back);
  }
}

function clipPolygons(node: BspNode, polygons: CsgPolygon[]): CsgPolygon[] {
  if (!node.plane) return polygons.slice();
  const front: CsgPolygon[] = [];
  const back: CsgPolygon[] = [];
  for (const poly of polygons) {
    splitPolygon(node.plane, poly, front, back, front, back);
  }
  if (node.front) {
    const clippedFront = clipPolygons(node.front, front);
    front.length = 0;
    for (const p of clippedFront) front.push(p);
  }
  if (node.back) {
    const clippedBack = clipPolygons(node.back, back);
    back.length = 0;
    for (const p of clippedBack) back.push(p);
  } else {
    back.length = 0;
  }
  return front.concat(back);
}

function clipTo(node: BspNode, other: BspNode): void {
  node.polygons = clipPolygons(other, node.polygons);
  if (node.front) clipTo(node.front, other);
  if (node.back) clipTo(node.back, other);
}

function invertNode(node: BspNode): void {
  for (const poly of node.polygons) {
    poly.verts.reverse();
    poly.plane = flipPlane(poly.plane);
  }
  if (node.plane) node.plane = flipPlane(node.plane);
  const front = node.front;
  node.front = node.back;
  node.back = front;
  if (node.front) invertNode(node.front);
  if (node.back) invertNode(node.back);
}

function allPolygons(node: BspNode): CsgPolygon[] {
  const out: CsgPolygon[] = node.polygons.slice();
  if (node.front) {
    const pf = allPolygons(node.front);
    for (const p of pf) out.push(p);
  }
  if (node.back) {
    const pb = allPolygons(node.back);
    for (const p of pb) out.push(p);
  }
  return out;
}

function polysToGeometry(polys: CsgPolygon[]): Geometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const poly of polys) {
    const verts = poly.verts;
    if (verts.length < 3) continue;
    const v0 = verts[0];
    for (let i = 1; i < verts.length - 1; i++) {
      const v1 = verts[i], v2 = verts[i + 1];
      const ux = v1.x - v0.x, uy = v1.y - v0.y, uz = v1.z - v0.z;
      const vx = v2.x - v0.x, vy = v2.y - v0.y, vz = v2.z - v0.z;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl <= 1e-12) continue;
      nx /= nl; ny /= nl; nz /= nl;
      for (const p of [v0, v1, v2]) {
        const id = positions.length / 3;
        positions.push(p.x, p.y, p.z);
        normals.push(nx, ny, nz);
        uvs.push(Number.isFinite(p.u) ? p.u : 0, Number.isFinite(p.v) ? p.v : 0);
        indices.push(id);
      }
    }
  }
  if (indices.length === 0) return emptyGeometry();
  return buildGeometry({ positions, normals, indices, uv: uvs }, true);
}

/**
 * Solid boolean via a deterministic BSP CSG tree.
 * Convention: both inputs are closed, outward-wound solids (open or
 * non-manifold meshes give undefined results); coplanar faces are supported
 * with an epsilon of 1e-5 m. Returns flat-shaded triangle geometry (UVs are
 * carried through cuts); an empty result is possible (e.g. disjoint
 * intersection).
 */
export function booleanGeometry(a: Geometry, b: Geometry, op: BooleanOp): Geometry {
  if (op !== "union" && op !== "difference" && op !== "intersect") {
    throw new Error('booleanGeometry: op must be "union", "difference" or "intersect"');
  }
  const aPolys = geometryToPolys(a);
  const bPolys = geometryToPolys(b);
  if (aPolys.length === 0 || bPolys.length === 0) {
    if (op === "union") {
      if (aPolys.length === 0 && bPolys.length === 0) return emptyGeometry();
      return polysToGeometry(aPolys.length > 0 ? aPolys : bPolys);
    }
    if (op === "difference") return polysToGeometry(aPolys);
    return emptyGeometry();
  }
  const na = makeNode();
  const nb = makeNode();
  buildNode(na, aPolys);
  buildNode(nb, bPolys);
  let result: CsgPolygon[];
  if (op === "union") {
    clipTo(na, nb);
    clipTo(nb, na);
    invertNode(nb);
    clipTo(nb, na);
    invertNode(nb);
    buildNode(na, allPolygons(nb));
    result = allPolygons(na);
  } else if (op === "difference") {
    invertNode(na);
    clipTo(na, nb);
    clipTo(nb, na);
    invertNode(nb);
    clipTo(nb, na);
    invertNode(nb);
    buildNode(na, allPolygons(nb));
    invertNode(na);
    result = allPolygons(na);
  } else {
    invertNode(na);
    clipTo(nb, na);
    invertNode(nb);
    clipTo(na, nb);
    clipTo(nb, na);
    buildNode(na, allPolygons(nb));
    invertNode(na);
    result = allPolygons(na);
  }
  return polysToGeometry(result);
}
