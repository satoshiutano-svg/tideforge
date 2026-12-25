// Phase 3 pipeline: automatic chart unwrap + atlas packing, deterministic
// CPU high→low bake (albedo / tangent normal / ORM) over a BVH, LOD chains and
// collision proxies. Pure TypeScript, deterministic, no dependencies.
import {
  type BakedMaps,
  type ColorInput,
  type Geometry,
  type MapSize,
  type TextureKind,
  type Vec3,
  MAP_SIZES,
  TAU,
  clamp,
  cross,
  normalize,
  parseColor,
  texturePattern,
} from "./core.ts";
import { box, computeTangents, cylinder, mergeGeometries, sphere, transformGeometry, triangleCount } from "./geometry.ts";
import { decimateGeometry } from "./mesh-ops.ts";
import { encodeRgbaPng } from "./maps.ts";

function assertGeometry(g: Geometry, label: string): void {
  if (!g || typeof g !== "object" || !(g.positions instanceof Float32Array) || !(g.indices instanceof Uint32Array)) {
    throw new Error(`${label}: expected a Geometry`);
  }
}

// ---------------------------------------------------------------------------
// Auto-unwrap: 6-way box projection charts + deterministic shelf packing
// ---------------------------------------------------------------------------

export interface UnwrapOptions {
  /** Atlas resolution in pixels (power of two, 64..4096; default 512). */
  size?: number;
  /** Padding around every chart and the atlas border in pixels (default 4). */
  padding?: number;
}

export interface AtlasChart {
  id: number;
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  triangles: number;
  /** Pixel rectangle of the packed chart (inside its padding). */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AtlasResult {
  /** New geometry with duplicated seam vertices, packed 0..1 UVs and tangents. */
  geometry: Geometry;
  atlasSize: number;
  charts: AtlasChart[];
  /** Fraction of the atlas covered by chart rectangles (including padding). */
  occupancy: number;
  /** Atlas pixels per metre (uniform across all charts). */
  texelDensity: number;
}

function projectAxis(axis: number, sign: number, x: number, y: number, z: number): [number, number] {
  if (axis === 0) return [sign * y, z];
  if (axis === 1) return [sign * z, x];
  return [sign * x, y];
}

/**
 * Auto-unwrap a generated mesh: triangles are grouped into six box-projection
 * charts (dominant face normal axis + sign, giving natural seams at 45° turns),
 * projected at true metric scale and packed without overlap into one atlas.
 */
export function unwrapAtlas(g: Geometry, opts: UnwrapOptions = {}): AtlasResult {
  assertGeometry(g, "unwrapAtlas");
  const size = opts.size ?? 512;
  const padding = opts.padding ?? 4;
  if (!Number.isInteger(size) || size < 64 || size > 4096 || (size & (size - 1)) !== 0) {
    throw new Error("unwrapAtlas: size must be a power of two between 64 and 4096");
  }
  if (!Number.isInteger(padding) || padding < 0 || padding > 64) {
    throw new Error("unwrapAtlas: padding must be an integer 0..64 pixels");
  }
  const triTotal = g.indices.length / 3;
  if (triTotal === 0) throw new Error("unwrapAtlas: geometry has no triangles");
  const P = g.positions;
  const N = g.normals;
  const I = g.indices;

  interface ChartBuild {
    id: number;
    axis: 0 | 1 | 2;
    sign: 1 | -1;
    orig: number[];
    localOf: Map<number, number>;
    u2: number[];
    v2: number[];
    indices: number[];
    minU: number;
    maxU: number;
    minV: number;
    maxV: number;
    tris: number;
  }
  const builds: ChartBuild[] = [];
  for (let cid = 0; cid < 6; cid++) {
    builds.push({
      id: cid, axis: Math.floor(cid / 2) as 0 | 1 | 2, sign: cid % 2 === 0 ? 1 : -1,
      orig: [], localOf: new Map(), u2: [], v2: [], indices: [],
      minU: Infinity, maxU: -Infinity, minV: Infinity, maxV: -Infinity, tris: 0,
    });
  }
  for (let t = 0; t < triTotal; t++) {
    const ia = I[t * 3], ib = I[t * 3 + 1], ic = I[t * 3 + 2];
    const ax = P[ib * 3] - P[ia * 3], ay = P[ib * 3 + 1] - P[ia * 3 + 1], az = P[ib * 3 + 2] - P[ia * 3 + 2];
    const bx = P[ic * 3] - P[ia * 3], by = P[ic * 3 + 1] - P[ia * 3 + 1], bz = P[ic * 3 + 2] - P[ia * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-18) continue; // degenerate sliver gets no UV space
    nx /= nl; ny /= nl; nz /= nl;
    const anx = Math.abs(nx), any = Math.abs(ny), anz = Math.abs(nz);
    let axis: 0 | 1 | 2 = 2;
    let sign: 1 | -1 = nz >= 0 ? 1 : -1;
    if (anx >= any && anx >= anz) { axis = 0; sign = nx >= 0 ? 1 : -1; }
    else if (any >= anx && any >= anz) { axis = 1; sign = ny >= 0 ? 1 : -1; }
    const chart = builds[axis * 2 + (sign > 0 ? 0 : 1)];
    const corner = (vi: number): number => {
      let li = chart.localOf.get(vi);
      if (li === undefined) {
        li = chart.orig.length;
        chart.localOf.set(vi, li);
        chart.orig.push(vi);
        const [u, v] = projectAxis(axis, sign, P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]);
        chart.u2.push(u);
        chart.v2.push(v);
        if (u < chart.minU) chart.minU = u;
        if (u > chart.maxU) chart.maxU = u;
        if (v < chart.minV) chart.minV = v;
        if (v > chart.maxV) chart.maxV = v;
      }
      return li;
    };
    chart.indices.push(corner(ia), corner(ib), corner(ic));
    chart.tris++;
  }
  const active = builds.filter((b) => b.tris > 0);
  const totalArea = active.reduce((sum, b) => sum + (b.maxU - b.minU) * (b.maxV - b.minV), 0);

  // Shelf-pack the chart rectangles. Shrink the scale until everything fits.
  interface Packed { b: ChartBuild; x: number; y: number; w: number; h: number; }
  let scale = totalArea > 1e-12 ? Math.sqrt(((size - 2 * padding) * (size - 2 * padding) * 0.9) / totalArea) : 1;
  let packed: Packed[] = [];
  for (let attempt = 0; attempt < 64; attempt++) {
    let x = padding, y = padding, rowH = 0, ok = true;
    const placed: Packed[] = [];
    for (const b of active) {
      const w = Math.ceil((b.maxU - b.minU) * scale) + 2 * padding;
      const h = Math.ceil((b.maxV - b.minV) * scale) + 2 * padding;
      if (w > size || h > size) { ok = false; break; }
      if (x + w > size) { x = padding; y += rowH; rowH = 0; }
      if (y + h > size) { ok = false; break; }
      placed.push({ b, x: x + padding, y: y + padding, w: w - 2 * padding, h: h - 2 * padding });
      x += w;
      if (h > rowH) rowH = h;
    }
    if (ok) { packed = placed; break; }
    scale *= 0.85;
  }
  if (packed.length === 0) throw new Error("unwrapAtlas: charts do not fit the atlas (increase size)");

  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  const charts: AtlasChart[] = [];
  let base = 0;
  for (const p of packed) {
    const b = p.b;
    for (let li = 0; li < b.orig.length; li++) {
      const vi = b.orig[li];
      positions.push(P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]);
      normals.push(N[vi * 3], N[vi * 3 + 1], N[vi * 3 + 2]);
      uvs.push(
        clamp((p.x + (b.u2[li] - b.minU) * scale) / size, 0, 1),
        clamp((p.y + (b.v2[li] - b.minV) * scale) / size, 0, 1),
      );
    }
    for (const idx of b.indices) indices.push(base + idx);
    charts.push({
      id: b.id, axis: b.axis, sign: b.sign, triangles: b.tris,
      x: p.x, y: p.y, width: p.w, height: p.h,
    });
    base += b.orig.length;
  }
  const out: Geometry = {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    uv: new Float32Array(uvs),
  };
  out.tangents = computeTangents(out);
  let used = 0;
  for (const p of packed) used += (p.w + 2 * padding) * (p.h + 2 * padding);
  return { geometry: out, atlasSize: size, charts, occupancy: used / (size * size), texelDensity: scale };
}

// ---------------------------------------------------------------------------
// BVH over triangles (median split) + Möller–Trumbore ray queries
// ---------------------------------------------------------------------------

export interface BvhHit {
  t: number;
  /** Triangle index in the source geometry. */
  tri: number;
  /** Barycentric weights: normal = (1-u-v)*n0 + u*n1 + v*n2. */
  u: number;
  v: number;
}

export interface TriangleBvh {
  geometry: Geometry;
  nodes: Array<{ min: number[]; max: number[]; left: number; right: number; start: number; count: number }>;
  /** Triangle indices grouped by BVH leaf order. */
  order: Uint32Array;
}

/** Build a deterministic BVH over a geometry's triangles. */
export function buildBvh(g: Geometry): TriangleBvh {
  assertGeometry(g, "buildBvh");
  const P = g.positions, I = g.indices;
  const triCount = I.length / 3;
  const bounds = new Float32Array(triCount * 6);
  const cent = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = I[t * 3 + k] * 3;
      const x = P[vi], y = P[vi + 1], z = P[vi + 2];
      if (x < bounds[t * 6]) bounds[t * 6] = x;
      if (y < bounds[t * 6 + 1]) bounds[t * 6 + 1] = y;
      if (z < bounds[t * 6 + 2]) bounds[t * 6 + 2] = z;
      if (x > bounds[t * 6 + 3]) bounds[t * 6 + 3] = x;
      if (y > bounds[t * 6 + 4]) bounds[t * 6 + 4] = y;
      if (z > bounds[t * 6 + 5]) bounds[t * 6 + 5] = z;
    }
    cent[t * 3] = (bounds[t * 6] + bounds[t * 6 + 3]) * 0.5;
    cent[t * 3 + 1] = (bounds[t * 6 + 1] + bounds[t * 6 + 4]) * 0.5;
    cent[t * 3 + 2] = (bounds[t * 6 + 2] + bounds[t * 6 + 5]) * 0.5;
  }
  const order = new Uint32Array(triCount);
  for (let t = 0; t < triCount; t++) order[t] = t;
  const nodes: TriangleBvh["nodes"] = [];
  const build = (start: number, end: number): number => {
    const id = nodes.length;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let k = start; k < end; k++) {
      const t = order[k];
      const b = t * 6;
      if (bounds[b] < minX) minX = bounds[b];
      if (bounds[b + 1] < minY) minY = bounds[b + 1];
      if (bounds[b + 2] < minZ) minZ = bounds[b + 2];
      if (bounds[b + 3] > maxX) maxX = bounds[b + 3];
      if (bounds[b + 4] > maxY) maxY = bounds[b + 4];
      if (bounds[b + 5] > maxZ) maxZ = bounds[b + 5];
    }
    nodes.push({ min: [minX, minY, minZ], max: [maxX, maxY, maxZ], left: -1, right: -1, start, count: end - start });
    if (end - start > 4) {
      let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
      for (let k = start; k < end; k++) {
        const t = order[k] * 3;
        if (cent[t] < cx0) cx0 = cent[t];
        if (cent[t + 1] < cy0) cy0 = cent[t + 1];
        if (cent[t + 2] < cz0) cz0 = cent[t + 2];
        if (cent[t] > cx1) cx1 = cent[t];
        if (cent[t + 1] > cy1) cy1 = cent[t + 1];
        if (cent[t + 2] > cz1) cz1 = cent[t + 2];
      }
      const ex = cx1 - cx0, ey = cy1 - cy0, ez = cz1 - cz0;
      const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
      const mid = (start + end) >> 1;
      order.subarray(start, end).sort((a, b) => cent[a * 3 + axis] - cent[b * 3 + axis] || a - b);
      const left = build(start, mid);
      const right = build(mid, end);
      nodes[id].left = left;
      nodes[id].right = right;
      nodes[id].start = 0;
      nodes[id].count = 0;
    }
    return id;
  };
  if (triCount > 0) build(0, triCount);
  return { geometry: g, nodes, order };
}

function rayBox(
  ox: number, oy: number, oz: number, idx: number, idy: number, idz: number,
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, tMax: number,
): boolean {
  let t0 = (minX - ox) * idx, t1 = (maxX - ox) * idx;
  if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
  let tmin = t0, tmax = t1;
  t0 = (minY - oy) * idy; t1 = (maxY - oy) * idy;
  if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
  if (t0 > tmin) tmin = t0;
  if (t1 < tmax) tmax = t1;
  t0 = (minZ - oz) * idz; t1 = (maxZ - oz) * idz;
  if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp; }
  if (t0 > tmin) tmin = t0;
  if (t1 < tmax) tmax = t1;
  return tmax >= Math.max(0, tmin) && tmin <= tMax;
}

/** Nearest ray hit along a unit direction; returns null when nothing is hit within tMax. */
export function raycastBvh(bvh: TriangleBvh, origin: Vec3, dir: Vec3, tMax = Infinity): BvhHit | null {
  const nodes = bvh.nodes;
  if (nodes.length === 0) return null;
  const P = bvh.geometry.positions, I = bvh.geometry.indices;
  const ox = origin[0], oy = origin[1], oz = origin[2];
  const dx = dir[0], dy = dir[1], dz = dir[2];
  const idx = Math.abs(dx) > 1e-12 ? 1 / dx : 1e12, idy = Math.abs(dy) > 1e-12 ? 1 / dy : 1e12, idz = Math.abs(dz) > 1e-12 ? 1 / dz : 1e12;
  let bestT = tMax, bestTri = -1, bestU = 0, bestV = 0;
  const stack = [0];
  while (stack.length > 0) {
    const ni = stack.pop()!;
    const n = nodes[ni];
    if (!rayBox(ox, oy, oz, idx, idy, idz, n.min[0], n.min[1], n.min[2], n.max[0], n.max[1], n.max[2], bestT)) continue;
    if (n.left >= 0) { stack.push(n.left, n.right); continue; }
    for (let k = n.start; k < n.start + n.count; k++) {
      const t = bvh.order[k];
      const ia = I[t * 3] * 3, ib = I[t * 3 + 1] * 3, ic = I[t * 3 + 2] * 3;
      const e1x = P[ib] - P[ia], e1y = P[ib + 1] - P[ia + 1], e1z = P[ib + 2] - P[ia + 2];
      const e2x = P[ic] - P[ia], e2y = P[ic + 1] - P[ia + 1], e2z = P[ic + 2] - P[ia + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (det > -1e-12 && det < 1e-12) continue;
      const inv = 1 / det;
      const tx = ox - P[ia], ty = oy - P[ia + 1], tz = oz - P[ia + 2];
      const u = (tx * px + ty * py + tz * pz) * inv;
      if (u < -1e-7 || u > 1 + 1e-7) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < -1e-7 || u + v > 1 + 1e-7) continue;
      const hitT = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (hitT > 1e-6 && hitT < bestT) {
        bestT = hitT; bestTri = t; bestU = u; bestV = v;
      }
    }
  }
  if (bestTri < 0) return null;
  return { t: bestT, tri: bestTri, u: bestU, v: bestV };
}

// ---------------------------------------------------------------------------
// High → low bake
// ---------------------------------------------------------------------------

export interface BakeOptions {
  /** Output map resolution (256|512|1024|2048; default 256). */
  size?: MapSize;
  /** Edge dilation in pixels to hide seams (default 4). */
  padding?: number;
  /** Half cage height in metres: rays search +/- cage around the low surface (default 0.02). */
  cage?: number;
  /** Hemisphere AO rays per texel (0 disables AO; default 6). */
  aoSamples?: number;
  /** AO max ray distance in metres (default 0.2). */
  aoDistance?: number;
  /** Base sRGB colour for albedo where no pattern/detail overrides it (default "#8a8a8a"). */
  color?: ColorInput;
  /** Tileable pattern multiplied into the albedo + roughness (e.g. "fabric", "skin", "camo"). */
  pattern?: TextureKind;
  /** Pattern frequency in tiles per metre (default 6). */
  patternScale?: number;
  /** Pattern contrast 0..1 (default 0.35). */
  patternStrength?: number;
  /** ORM roughness channel (default 0.7). */
  roughness?: number;
  /** ORM metallic channel (default 0). */
  metallic?: number;
  /** Optional procedural albedo override: returns sRGB 0..255 at a high-surface point/normal. */
  detail?: (p: Vec3, n: Vec3, lowP: Vec3, lowN: Vec3) => [number, number, number];
}

export interface BakeResult extends BakedMaps {
  size: MapSize;
  albedo: Uint8Array;
  normal: Uint8Array;
  orm: Uint8Array;
  /** Fraction of texels covered by low UVs before dilation. */
  coverage: number;
  /** Fraction of covered texels whose cage ray hit the high mesh. */
  hitRate: number;
}

/**
 * Deterministic high→low bake. The low mesh must have 0..1 atlas UVs (use
 * unwrapAtlas first); every covered texel finds the low surface point via UV
 * rasterisation, casts a cage ray onto the high mesh for the tangent-space
 * normal, gathers hemisphere AO over the high BVH, and writes albedo
 * (colour x pattern x cavity) + packed ORM.
 */
export function bakeMaps(low: Geometry, high: Geometry, opts: BakeOptions = {}): BakeResult {
  assertGeometry(low, "bakeMaps low");
  assertGeometry(high, "bakeMaps high");
  const size = opts.size ?? 256;
  if (!MAP_SIZES.includes(size)) throw new Error(`bakeMaps: size must be one of ${MAP_SIZES.join(", ")}`);
  const padding = opts.padding ?? 4;
  const cage = opts.cage ?? 0.02;
  const aoSamples = opts.aoSamples ?? 6;
  const aoDistance = opts.aoDistance ?? 0.2;
  const roughness = clamp(opts.roughness ?? 0.7, 0.04, 1);
  const metallic = clamp(opts.metallic ?? 0, 0, 1);
  const pattern = opts.pattern;
  const patternScale = opts.patternScale ?? 6;
  const patternStrength = clamp(opts.patternStrength ?? 0.35, 0, 1);
  if (!Number.isInteger(padding) || padding < 0 || padding > 32) throw new Error("bakeMaps: padding must be an integer 0..32 pixels");
  if (!(cage > 0 && Number.isFinite(cage))) throw new Error("bakeMaps: cage must be a positive finite number");
  if (!Number.isInteger(aoSamples) || aoSamples < 0 || aoSamples > 64) throw new Error("bakeMaps: aoSamples must be an integer 0..64");
  if (!(aoDistance > 0 && Number.isFinite(aoDistance))) throw new Error("bakeMaps: aoDistance must be a positive finite number");
  if (pattern !== undefined && typeof pattern !== "string") throw new Error("bakeMaps: pattern must be a TextureKind name");

  const LU = low.uv;
  if (!LU || LU.length !== (low.positions.length / 3) * 2) {
    throw new Error("bakeMaps: low geometry needs UVs (run unwrapAtlas first)");
  }
  const LP = low.positions, LN = low.normals, LI = low.indices;
  const lowTris = LI.length / 3;
  const highBvh = buildBvh(high);
  const lowBvh = buildBvh(low);
  const highP = high.positions, highN = high.normals, highI = high.indices;

  // 1) UV-space rasterisation: pixel -> low triangle.
  const texTri = new Int32Array(size * size).fill(-1);
  for (let t = 0; t < lowTris; t++) {
    const ia = LI[t * 3], ib = LI[t * 3 + 1], ic = LI[t * 3 + 2];
    const ax = LU[ia * 2] * size, ay = LU[ia * 2 + 1] * size;
    const bx = LU[ib * 2] * size, by = LU[ib * 2 + 1] * size;
    const cx = LU[ic * 2] * size, cy = LU[ic * 2 + 1] * size;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        texTri[y * size + x] = t;
      }
    }
  }

  const base01 = parseColor(opts.color ?? "#8a8a8a", "bakeMaps.color");
  const base: [number, number, number] = [base01[0] * 255, base01[1] * 255, base01[2] * 255];
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const setDefault = (i: number): void => {
    const o = i * 4;
    albedo[o] = base[0]; albedo[o + 1] = base[1]; albedo[o + 2] = base[2]; albedo[o + 3] = 255;
    normal[o] = 128; normal[o + 1] = 128; normal[o + 2] = 255; normal[o + 3] = 255;
    orm[o] = 255; orm[o + 1] = Math.round(roughness * 255); orm[o + 2] = Math.round(metallic * 255); orm[o + 3] = 255;
  };
  for (let i = 0; i < size * size; i++) setDefault(i);

  // 2) Per-texel bake on covered texels.
  const filled = new Uint8Array(size * size);
  let covered = 0, hits = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pix = y * size + x;
      const t = texTri[pix];
      if (t < 0) continue;
      filled[pix] = 1;
      covered++;
      const ia = LI[t * 3], ib = LI[t * 3 + 1], ic = LI[t * 3 + 2];
      const ax = LU[ia * 2] * size, ay = LU[ia * 2 + 1] * size;
      const bx = LU[ib * 2] * size, by = LU[ib * 2 + 1] * size;
      const cx = LU[ic * 2] * size, cy = LU[ic * 2 + 1] * size;
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const px = x + 0.5, py = y + 0.5;
      let w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
      let w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
      let w2 = 1 - w0 - w1;
      w0 = Math.max(0, w0); w1 = Math.max(0, w1); w2 = Math.max(0, w2);
      const ws = w0 + w1 + w2;
      w0 /= ws; w1 /= ws; w2 /= ws;
      const pL: Vec3 = [
        LP[ia * 3] * w0 + LP[ib * 3] * w1 + LP[ic * 3] * w2,
        LP[ia * 3 + 1] * w0 + LP[ib * 3 + 1] * w1 + LP[ic * 3 + 1] * w2,
        LP[ia * 3 + 2] * w0 + LP[ib * 3 + 2] * w1 + LP[ic * 3 + 2] * w2,
      ];
      let nLx = LN[ia * 3] * w0 + LN[ib * 3] * w1 + LN[ic * 3] * w2;
      let nLy = LN[ia * 3 + 1] * w0 + LN[ib * 3 + 1] * w1 + LN[ic * 3 + 1] * w2;
      let nLz = LN[ia * 3 + 2] * w0 + LN[ib * 3 + 2] * w1 + LN[ic * 3 + 2] * w2;
      const nLl = Math.hypot(nLx, nLy, nLz) || 1;
      nLx /= nLl; nLy /= nLl; nLz /= nLl;
      const nL: Vec3 = [nLx, nLy, nLz];

      // Low-surface tangent frame from this triangle's UV derivatives.
      const e1x = LP[ib * 3] - LP[ia * 3], e1y = LP[ib * 3 + 1] - LP[ia * 3 + 1], e1z = LP[ib * 3 + 2] - LP[ia * 3 + 2];
      const e2x = LP[ic * 3] - LP[ia * 3], e2y = LP[ic * 3 + 1] - LP[ia * 3 + 1], e2z = LP[ic * 3 + 2] - LP[ia * 3 + 2];
      const du1 = LU[ib * 2] - LU[ia * 2], dv1 = LU[ib * 2 + 1] - LU[ia * 2 + 1];
      const du2 = LU[ic * 2] - LU[ia * 2], dv2 = LU[ic * 2 + 1] - LU[ia * 2 + 1];
      const det = du1 * dv2 - du2 * dv1;
      let Tx = 1, Ty = 0, Tz = 0, wSign = 1;
      if (Math.abs(det) > 1e-16) {
        const r = 1 / det;
        let tx = (e1x * dv2 - e2x * dv1) * r, ty = (e1y * dv2 - e2y * dv1) * r, tz = (e1z * dv2 - e2z * dv1) * r;
        const dt = tx * nLx + ty * nLy + tz * nLz;
        tx -= nLx * dt; ty -= nLy * dt; tz -= nLz * dt;
        const tl = Math.hypot(tx, ty, tz);
        if (tl > 1e-12) {
          Tx = tx / tl; Ty = ty / tl; Tz = tz / tl;
          const bRawX = (e2x * du1 - e1x * du2) * r, bRawY = (e2y * du1 - e1y * du2) * r, bRawZ = (e2z * du1 - e1z * du2) * r;
          // B = cross(nL, T): handedness sign relative to +v direction.
          const bCrossX = nLy * Tz - nLz * Ty, bCrossY = nLz * Tx - nLx * Tz, bCrossZ = nLx * Ty - nLy * Tx;
          wSign = bCrossX * bRawX + bCrossY * bRawY + bCrossZ * bRawZ >= 0 ? 1 : -1;
        }
      }
      const Bx = (nLy * Tz - nLz * Ty) * wSign, By = (nLz * Tx - nLx * Tz) * wSign, Bz = (nLx * Ty - nLy * Tx) * wSign;

      // Cage ray: from pL + nL*cage straight down -nL.
      const orig: Vec3 = [pL[0] + nLx * cage, pL[1] + nLy * cage, pL[2] + nLz * cage];
      const dir: Vec3 = [-nLx, -nLy, -nLz];
      const hit = raycastBvh(highBvh, orig, dir, 2 * cage);
      let pHx = pL[0], pHy = pL[1], pHz = pL[2];
      let nHx = nLx, nHy = nLy, nHz = nLz;
      if (hit) {
        hits++;
        pHx = orig[0] + dir[0] * hit.t; pHy = orig[1] + dir[1] * hit.t; pHz = orig[2] + dir[2] * hit.t;
        const ha = hit.tri * 3;
        const h0 = highI[ha], h1 = highI[ha + 1], h2 = highI[ha + 2];
        const hw0 = 1 - hit.u - hit.v;
        nHx = highN[h0 * 3] * hw0 + highN[h1 * 3] * hit.u + highN[h2 * 3] * hit.v;
        nHy = highN[h0 * 3 + 1] * hw0 + highN[h1 * 3 + 1] * hit.u + highN[h2 * 3 + 1] * hit.v;
        nHz = highN[h0 * 3 + 2] * hw0 + highN[h1 * 3 + 2] * hit.u + highN[h2 * 3 + 2] * hit.v;
        const hnl = Math.hypot(nHx, nHy, nHz) || 1;
        nHx /= hnl; nHy /= hnl; nHz /= hnl;
      }

      // Tangent-space normal relative to the low frame.
      if (hit) {
        let nx = nHx * Tx + nHy * Ty + nHz * Tz;
        let ny = nHx * Bx + nHy * By + nHz * Bz;
        let nz = nHx * nLx + nHy * nLy + nHz * nLz;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        const o = pix * 4;
        normal[o] = Math.round(clamp(nx * 0.5 + 0.5, 0, 1) * 255);
        normal[o + 1] = Math.round(clamp(ny * 0.5 + 0.5, 0, 1) * 255);
        normal[o + 2] = Math.round(clamp(nz * 0.5 + 0.5, 0, 1) * 255);
        normal[o + 3] = 255;
      }

      // Hemisphere AO over the high mesh.
      let ao = 1;
      if (aoSamples > 0) {
        const nH: Vec3 = [nHx, nHy, nHz];
        const ref: Vec3 = Math.abs(nHx) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        const t1 = normalize(cross(nH, ref));
        const t2 = cross(nH, t1);
        const aoOrigin: Vec3 = [pHx + nHx * 2e-3, pHy + nHy * 2e-3, pHz + nHz * 2e-3];
        let occ = 0;
        for (let s = 0; s < aoSamples; s++) {
          const u1 = (s + 0.5) / aoSamples;
          const phi = (s * 0.6180339887498949 + 0.137) * TAU;
          const rr = Math.sqrt(u1);
          const c = Math.cos(phi) * rr, sn = Math.sin(phi) * rr, up = Math.sqrt(Math.max(0, 1 - u1));
          const d: Vec3 = [
            t1[0] * c + t2[0] * sn + nH[0] * up,
            t1[1] * c + t2[1] * sn + nH[1] * up,
            t1[2] * c + t2[2] * sn + nH[2] * up,
          ];
          const h2 = raycastBvh(highBvh, aoOrigin, d, aoDistance);
          if (h2) occ += 1 - Math.min(1, h2.t / aoDistance) * 0.7;
        }
        ao = clamp(1 - occ / aoSamples, 0, 1);
      }
      // Curvature proxy from low-mesh occlusion (crevices slightly darker, sharper rough).
      const lh = raycastBvh(lowBvh, [pL[0] + nLx * 2e-3, pL[1] + nLy * 2e-3, pL[2] + nLz * 2e-3], nL, 0.04);
      const cavity = lh ? clamp(lh.t / 0.04, 0, 1) : 1;

      // Albedo: base (or detail callback) x pattern x AO/cavity.
      let cr = base[0], cg = base[1], cb = base[2];
      if (opts.detail) {
        const d = opts.detail([pHx, pHy, pHz], [nHx, nHy, nHz], pL, nL);
        cr = d[0]; cg = d[1]; cb = d[2];
      }
      let pat = 0.5;
      if (pattern) {
        pat = texturePattern(pattern, (pHx + pHz * 0.37) * patternScale, (pHy + pHz * 0.61) * patternScale);
      }
      const pMul = pattern ? 1 + patternStrength * (pat - 0.5) * 1.4 : 1;
      const shade = (0.8 + 0.2 * ao) * (0.9 + 0.1 * cavity);
      const o = pix * 4;
      albedo[o] = Math.round(clamp((cr * pMul * shade) / 255, 0, 1) * 255);
      albedo[o + 1] = Math.round(clamp((cg * pMul * shade) / 255, 0, 1) * 255);
      albedo[o + 2] = Math.round(clamp((cb * pMul * shade) / 255, 0, 1) * 255);
      albedo[o + 3] = 255;
      orm[o] = Math.round(ao * 255);
      orm[o + 1] = Math.round(clamp(roughness * (pattern ? 1 + 0.18 * (pat - 0.5) : 1), 0.04, 1) * 255);
      orm[o + 2] = Math.round(metallic * 255);
      orm[o + 3] = 255;
    }
  }

  // 3) Dilate covered islands outward by `padding` pixels to avoid seam bleeding.
  for (let pass = 0; pass < padding; pass++) {
    const prevFilled = filled.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const pix = y * size + x;
        if (prevFilled[pix]) continue;
        let n = 0, ar = 0, ag = 0, ab = 0, nr = 0, ng = 0, nb = 0, r = 0, g = 0, b = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= size || (dx === 0 && dy === 0)) continue;
            const q = yy * size + xx;
            if (!prevFilled[q]) continue;
            const o = q * 4;
            ar += albedo[o]; ag += albedo[o + 1]; ab += albedo[o + 2];
            nr += normal[o]; ng += normal[o + 1]; nb += normal[o + 2];
            r += orm[o]; g += orm[o + 1]; b += orm[o + 2];
            n++;
          }
        }
        if (n === 0) continue;
        const o = pix * 4;
        albedo[o] = Math.round(ar / n); albedo[o + 1] = Math.round(ag / n); albedo[o + 2] = Math.round(ab / n);
        normal[o] = Math.round(nr / n); normal[o + 1] = Math.round(ng / n); normal[o + 2] = Math.round(nb / n);
        orm[o] = Math.round(r / n); orm[o + 1] = Math.round(g / n); orm[o + 2] = Math.round(b / n);
        filled[pix] = 1;
      }
    }
  }

  return {
    size, albedo, normal, orm,
    coverage: covered / (size * size),
    hitRate: covered > 0 ? hits / covered : 0,
  };
}

/** Encode one baked channel as PNG bytes (null when the channel was not baked). */
export function bakedPng(baked: BakedMaps, channel: "albedo" | "normal" | "orm"): Uint8Array | null {
  const rgba = channel === "albedo" ? baked.albedo : channel === "normal" ? baked.normal : baked.orm;
  return rgba ? encodeRgbaPng(baked.size, baked.size, rgba) : null;
}

// ---------------------------------------------------------------------------
// LOD chains
// ---------------------------------------------------------------------------

export interface LodChainOptions {
  /** Triangle ratios relative to the source mesh, in (0, 1) (default [0.5, 0.25]). */
  ratios?: number[];
  /** Do not emit LODs below this triangle count (default 64). */
  minTriangles?: number;
}

/** Returns [source, lod1, lod2, ...] with progressively simpler copies. */
export function lodChain(g: Geometry, opts: LodChainOptions = {}): Geometry[] {
  assertGeometry(g, "lodChain");
  const ratios = opts.ratios ?? [0.5, 0.25];
  const minTriangles = opts.minTriangles ?? 64;
  if (!Array.isArray(ratios) || ratios.length === 0) throw new Error("lodChain: ratios must be a non-empty array");
  const sourceTris = triangleCount(g);
  if (sourceTris === 0) throw new Error("lodChain: geometry has no triangles");
  const out: Geometry[] = [g];
  let prevTris = sourceTris;
  for (const ratio of ratios) {
    if (typeof ratio !== "number" || !Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) {
      throw new Error("lodChain: ratios must be numbers in (0, 1)");
    }
    const target = Math.max(minTriangles, Math.floor(sourceTris * ratio));
    if (target >= prevTris || sourceTris <= minTriangles) continue;
    const lod = decimateGeometry(g, { targetTriangles: target });
    const tris = triangleCount(lod);
    if (tris < prevTris) {
      out.push(lod);
      prevTris = tris;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Convex hull + collision proxies
// ---------------------------------------------------------------------------

export interface ConvexHullOptions {
  /** Points closer than this to hull faces count as inside (default 1e-7). */
  tolerance?: number;
  /** Subsample cap for large meshes (default 400 points). */
  maxPoints?: number;
}

function hullFromPoints(allPoints: Vec3[], tolerance: number, maxPoints: number): Geometry {
  // Deduplicate + cap sample size, always keeping the six axis extremes.
  const seen = new Set<string>();
  const unique: Vec3[] = [];
  for (const p of allPoints) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) throw new Error("convexHull: non-finite point");
    const key = `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)},${Math.round(p[2] * 1e6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(p);
  }
  if (unique.length < 4) throw new Error("convexHull: need at least 4 non-coplanar points");
  let pts = unique;
  if (unique.length > maxPoints) {
    const picked = new Set<number>();
    const extreme = (fn: (p: Vec3) => number): void => {
      let bi = 0, bv = fn(unique[0]);
      for (let i = 1; i < unique.length; i++) {
        const v = fn(unique[i]);
        if (v < bv) { bv = v; bi = i; }
      }
      picked.add(bi);
    };
    extreme((p) => p[0]); extreme((p) => -p[0]);
    extreme((p) => p[1]); extreme((p) => -p[1]);
    extreme((p) => p[2]); extreme((p) => -p[2]);
    const stride = Math.max(1, Math.floor(unique.length / Math.max(1, maxPoints - 6)));
    for (let i = 0; i < unique.length && picked.size < maxPoints; i += stride) picked.add(i);
    pts = [...picked].sort((a, b) => a - b).map((i) => unique[i]);
  }
  const n = pts.length;
  const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Initial tetrahedron: extreme along X, farthest point, farthest from line, farthest from plane.
  let i0 = 0;
  for (let i = 1; i < n; i++) if (pts[i][0] < pts[i0][0] || (pts[i][0] === pts[i0][0] && pts[i][1] < pts[i0][1])) i0 = i;
  let i1 = -1, d1 = -1;
  for (let i = 0; i < n; i++) {
    if (i === i0) continue;
    const d = dist(pts[i], pts[i0]);
    if (d > d1) { d1 = d; i1 = i; }
  }
  if (i1 < 0 || d1 < 1e-9) throw new Error("convexHull: points are coincident");
  const lx = pts[i1][0] - pts[i0][0], ly = pts[i1][1] - pts[i0][1], lz = pts[i1][2] - pts[i0][2];
  let i2 = -1, d2 = -1;
  for (let i = 0; i < n; i++) {
    if (i === i0 || i === i1) continue;
    const px = pts[i][0] - pts[i0][0], py = pts[i][1] - pts[i0][1], pz = pts[i][2] - pts[i0][2];
    const cx = ly * pz - lz * py, cy = lz * px - lx * pz, cz = lx * py - ly * px;
    const d = Math.hypot(cx, cy, cz);
    if (d > d2) { d2 = d; i2 = i; }
  }
  if (i2 < 0 || d2 < 1e-10) throw new Error("convexHull: points are collinear");
  const ux = pts[i1][0] - pts[i0][0], uy = pts[i1][1] - pts[i0][1], uz = pts[i1][2] - pts[i0][2];
  const vx = pts[i2][0] - pts[i0][0], vy = pts[i2][1] - pts[i0][1], vz = pts[i2][2] - pts[i0][2];
  const nx0 = uy * vz - uz * vy, ny0 = uz * vx - ux * vz, nz0 = ux * vy - uy * vx;
  let i3 = -1, d3 = -1;
  for (let i = 0; i < n; i++) {
    if (i === i0 || i === i1 || i === i2) continue;
    const px = pts[i][0] - pts[i0][0], py = pts[i][1] - pts[i0][1], pz = pts[i][2] - pts[i0][2];
    const d = Math.abs(nx0 * px + ny0 * py + nz0 * pz);
    if (d > d3) { d3 = d; i3 = i; }
  }
  if (i3 < 0 || d3 < 1e-10) throw new Error("convexHull: points are coplanar");
  const tetra = [i0, i1, i2, i3];
  const inside: Vec3 = [0, 1, 2].map((k) => (pts[i0][k] + pts[i1][k] + pts[i2][k] + pts[i3][k]) / 4) as Vec3;

  interface Face { a: number; b: number; c: number; nx: number; ny: number; nz: number; }
  const makeFace = (a: number, b: number, c: number): Face => {
    const ax = pts[b][0] - pts[a][0], ay = pts[b][1] - pts[a][1], az = pts[b][2] - pts[a][2];
    const bx = pts[c][0] - pts[a][0], by = pts[c][1] - pts[a][1], bz = pts[c][2] - pts[a][2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    // Outward means the interior reference point is behind the face plane.
    if (nx * (inside[0] - pts[a][0]) + ny * (inside[1] - pts[a][1]) + nz * (inside[2] - pts[a][2]) > 0) {
      return { a, b: c, c: b, nx: -nx, ny: -ny, nz: -nz };
    }
    return { a, b, c, nx, ny, nz };
  };
  let faces: Face[] = [
    makeFace(i0, i1, i2), makeFace(i0, i1, i3), makeFace(i0, i2, i3), makeFace(i1, i2, i3),
  ];
  const inTetra = new Set(tetra);
  for (let pi = 0; pi < n; pi++) {
    if (inTetra.has(pi)) continue;
    const p = pts[pi];
    const visible: Face[] = [];
    for (const f of faces) {
      const sd = f.nx * (p[0] - pts[f.a][0]) + f.ny * (p[1] - pts[f.a][1]) + f.nz * (p[2] - pts[f.a][2]);
      if (sd > tolerance) visible.push(f);
    }
    if (visible.length === 0) continue;
    const visSet = new Set(visible);
    const edgeCount = new Map<string, { a: number; b: number; count: number }>();
    for (const f of visible) {
      for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as const) {
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        const e = edgeCount.get(key);
        if (e) e.count++;
        else edgeCount.set(key, { a, b, count: 1 });
      }
    }
    const horizon: Array<{ a: number; b: number }> = [];
    for (const e of edgeCount.values()) if (e.count === 1) horizon.push({ a: e.a, b: e.b });
    faces = faces.filter((f) => !visSet.has(f));
    for (const e of horizon) faces.push(makeFace(e.a, e.b, pi));
  }
  if (faces.length < 4) throw new Error("convexHull: degenerate hull");
  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(faces.length * 9);
  const uvs = new Float32Array(faces.length * 6);
  const indices = new Uint32Array(faces.length * 3);
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let k = 0; k < 3; k++) {
      const p = pts[k === 0 ? f.a : k === 1 ? f.b : f.c];
      const o = fi * 9 + k * 3;
      positions[o] = p[0]; positions[o + 1] = p[1]; positions[o + 2] = p[2];
      normals[o] = f.nx; normals[o + 1] = f.ny; normals[o + 2] = f.nz;
      const uv = boxUvForHull(p, f.nx, f.ny, f.nz);
      uvs[(fi * 3 + k) * 2] = uv[0];
      uvs[(fi * 3 + k) * 2 + 1] = uv[1];
    }
    indices[fi * 3] = fi * 3;
    indices[fi * 3 + 1] = fi * 3 + 1;
    indices[fi * 3 + 2] = fi * 3 + 2;
  }
  const out: Geometry = { positions, normals, indices, uv: uvs };
  out.tangents = computeTangents(out);
  return out;
}

function boxUvForHull(p: Vec3, nx: number, ny: number, nz: number): [number, number] {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ay >= ax && ay >= az) return [p[0], p[2]];
  if (ax >= az) return [p[2], p[1]];
  return [p[0], p[1]];
}

/** Convex hull of a point cloud or mesh, as a flat-shaded indexed Geometry. */
export function convexHull(input: Vec3[] | Geometry, opts: ConvexHullOptions = {}): Geometry {
  const tolerance = opts.tolerance ?? 1e-7;
  const maxPoints = opts.maxPoints ?? 400;
  if (!(tolerance > 0 && Number.isFinite(tolerance))) throw new Error("convexHull: tolerance must be positive");
  if (!Number.isInteger(maxPoints) || maxPoints < 8) throw new Error("convexHull: maxPoints must be an integer >= 8");
  if (Array.isArray(input)) {
    if (input.length > 0 && (!Array.isArray(input[0]) || input[0].length !== 3)) throw new Error("convexHull: points must be [x, y, z] triples");
    return hullFromPoints(input, tolerance, maxPoints);
  }
  assertGeometry(input, "convexHull");
  const pts: Vec3[] = [];
  for (let i = 0; i < input.positions.length; i += 3) pts.push([input.positions[i], input.positions[i + 1], input.positions[i + 2]]);
  return hullFromPoints(pts, tolerance, maxPoints);
}

export type CollisionShape = "hull" | "box" | "sphere" | "capsule";

/** Simple convex collision proxy around a mesh: hull, box, sphere or upright capsule. */
export function collisionProxy(geometry: Geometry, shape: CollisionShape = "hull"): Geometry {
  assertGeometry(geometry, "collisionProxy");
  if (!["hull", "box", "sphere", "capsule"].includes(shape)) {
    throw new Error('collisionProxy: shape must be "hull", "box", "sphere" or "capsule"');
  }
  const P = geometry.positions;
  if (P.length === 0) throw new Error("collisionProxy: geometry is empty");
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (P[i + k] < min[k]) min[k] = P[i + k];
      if (P[i + k] > max[k]) max[k] = P[i + k];
    }
  }
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  if (shape === "hull") return convexHull(geometry);
  if (shape === "box") {
    return transformGeometry(box({ size: [Math.max(1e-4, size[0]), Math.max(1e-4, size[1]), Math.max(1e-4, size[2])] }), { pos: center });
  }
  const radius = Math.max(1e-4, Math.max(size[0], size[2]) * 0.5);
  if (shape === "sphere") {
    return transformGeometry(sphere({ radius, widthSegments: 16, heightSegments: 12 }), { pos: center });
  }
  // Capsule along +Y spanning the bounding box.
  const cylH = Math.max(0, size[1] - 2 * radius);
  const parts: Geometry[] = [];
  if (cylH > 1e-4) parts.push(cylinder({ radius, height: cylH, segments: 16, cap: false }));
  parts.push(transformGeometry(sphere({ radius, widthSegments: 16, heightSegments: 8 }), { pos: [0, cylH * 0.5, 0] }));
  parts.push(transformGeometry(sphere({ radius, widthSegments: 16, heightSegments: 8 }), { pos: [0, -cylH * 0.5, 0] }));
  return transformGeometry(mergeGeometries(parts), { pos: center });
}
