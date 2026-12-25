// Lane A Wave 1 — curve sweeps/ribbons and small shape kits.
// Pure points -> Geometry; deterministic parallel-transport framing.

import type { Geometry } from "./geometry.ts";
import { TAU, type Vec3, cross, dot, length, normalize, sub } from "./core.ts";
import { buildGeometry } from "./mesh-ops.ts";

export interface SweepCurveOptions {
  /** Round tube radius in metres (default 0.1). Mutually exclusive with `width`. */
  radius?: number;
  /** Round tube radial segments (>= 3, default 8). */
  radialSegments?: number;
  /** Ribbon width in metres. Setting this switches to ribbon mode. */
  width?: number;
  /** Ribbon thickness in metres (>= 0, default 0 = single-sided strip). */
  thickness?: number;
  /** Cross-section scale at the start of the curve (default 1). */
  taperStart?: number;
  /** Cross-section scale at the end of the curve (default 1; must equal taperStart when closed). */
  taperEnd?: number;
  /** Shorthand for [taperStart, taperEnd]. Overrides taperStart/taperEnd. */
  taper?: [number, number];
  /** Join the last point back to the first (default false). */
  closed?: boolean;
  /** Cap open ends (default true; ignored for zero-thickness ribbons). */
  caps?: boolean;
  /** Reference up direction for the initial frame (default [0, 1, 0]). */
  up?: [number, number, number];
}

/** Push a triangle if its area is non-degenerate. */
function pushTri(indices: number[], positions: number[], a: number, b: number, c: number): void {
  const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
  const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2];
  const cx = positions[c * 3], cy = positions[c * 3 + 1], cz = positions[c * 3 + 2];
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * nx + ny * ny + nz * nz > 1e-18) indices.push(a, b, c);
}

function validatePoint(p: unknown, index: number): Vec3 {
  if (!Array.isArray(p) || p.length !== 3 || p.some((n) => typeof n !== "number" || !Number.isFinite(n))) {
    throw new Error(`sweepCurve: point ${index} must be three finite numbers [x, y, z]`);
  }
  return [p[0], p[1], p[2]];
}

/**
 * Sweep a round tube or a ribbon along a polyline.
 * - Round mode (`width` omitted): `radius` (default 0.1) + `radialSegments` (default 8).
 * - Ribbon mode (`width` set): flat strip facing `up`; `thickness` > 0 makes a
 *   closed rectangular sweep with caps.
 * - `taperStart`/`taperEnd` (or `taper: [a, b]`) scale the cross-section
 *   linearly by arc length. UVs: u around the section (metres), v = arc length.
 */
export function sweepCurve(points: Vec3[], opts: SweepCurveOptions = {}): Geometry {
  if (!Array.isArray(points)) throw new Error("sweepCurve: points must be an array of [x,y,z]");
  const validated: Vec3[] = [];
  for (let i = 0; i < points.length; i++) validated.push(validatePoint(points[i], i));
  const closed = opts.closed === true;
  // Drop consecutive duplicate points.
  const pts: Vec3[] = [];
  for (const p of validated) {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 1e-9) pts.push(p);
  }
  if (closed && pts.length > 1) {
    const first = pts[0], last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) <= 1e-9) pts.pop();
  }
  const minPts = closed ? 3 : 2;
  if (pts.length < minPts) throw new Error(`sweepCurve: need at least ${minPts} distinct points`);
  const n = pts.length;

  const ribbon = opts.width !== undefined;
  let radius = 0.1;
  let width = 0;
  let thickness = 0;
  let rad = 8;
  if (ribbon) {
    if (opts.radius !== undefined) throw new Error("sweepCurve: use either radius (round) or width (ribbon), not both");
    width = opts.width as number;
    if (typeof width !== "number" || !Number.isFinite(width) || !(width > 0)) {
      throw new Error("sweepCurve: width must be a positive finite number");
    }
    thickness = opts.thickness ?? 0;
    if (typeof thickness !== "number" || !Number.isFinite(thickness) || thickness < 0) {
      throw new Error("sweepCurve: thickness must be a finite number >= 0");
    }
  } else {
    radius = opts.radius ?? 0.1;
    if (typeof radius !== "number" || !Number.isFinite(radius) || !(radius > 0)) {
      throw new Error("sweepCurve: radius must be a positive finite number");
    }
    rad = opts.radialSegments ?? 8;
    if (!Number.isInteger(rad) || rad < 3 || rad > 128) {
      throw new Error("sweepCurve: radialSegments must be an integer between 3 and 128");
    }
  }
  let taperStart = opts.taperStart ?? 1;
  let taperEnd = opts.taperEnd ?? 1;
  if (opts.taper !== undefined) {
    if (!Array.isArray(opts.taper) || opts.taper.length !== 2 || opts.taper.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
      throw new Error("sweepCurve: taper must be [startScale, endScale]");
    }
    taperStart = opts.taper[0];
    taperEnd = opts.taper[1];
  }
  if (!Number.isFinite(taperStart) || !Number.isFinite(taperEnd) || taperStart < 0 || taperEnd < 0) {
    throw new Error("sweepCurve: taper scales must be finite numbers >= 0");
  }
  if (closed && Math.abs(taperStart - taperEnd) > 1e-12) {
    throw new Error("sweepCurve: closed curves require equal taperStart and taperEnd");
  }
  if (opts.up !== undefined) {
    if (!Array.isArray(opts.up) || opts.up.length !== 3 || opts.up.some((v) => typeof v !== "number" || !Number.isFinite(v))) {
      throw new Error("sweepCurve: up must be three finite numbers");
    }
  }
  const upHint: Vec3 = opts.up ? [opts.up[0], opts.up[1], opts.up[2]] : [0, 1, 0];
  const caps = opts.caps !== false;

  // Arc length and tangents.
  const arcLen: number[] = [0];
  for (let i = 1; i < n; i++) {
    arcLen.push(arcLen[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  }
  const closeLen = closed ? Math.hypot(pts[0][0] - pts[n - 1][0], pts[0][1] - pts[n - 1][1], pts[0][2] - pts[n - 1][2]) : 0;
  const totalLen = arcLen[n - 1] + closeLen;
  const tangents: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    let prev = i - 1, next = i + 1;
    if (closed) { prev = (prev + n) % n; next = next % n; }
    else { if (prev < 0) prev = 0; if (next > n - 1) next = n - 1; }
    const d = sub(pts[next], pts[prev]);
    if (length(d) < 1e-12) tangents.push(i > 0 ? [...tangents[i - 1]] as Vec3 : [0, 0, 1]);
    else tangents.push(normalize(d));
  }

  // Parallel-transport frames with initial normal aligned to upHint.
  const framesN: Vec3[] = [];
  const framesB: Vec3[] = [];
  const t0 = tangents[0];
  const d0 = dot(upHint, t0);
  let n0: Vec3 = [upHint[0] - t0[0] * d0, upHint[1] - t0[1] * d0, upHint[2] - t0[2] * d0];
  if (length(n0) < 1e-6) {
    const alt: Vec3 = Math.abs(t0[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    const da = dot(alt, t0);
    n0 = [alt[0] - t0[0] * da, alt[1] - t0[1] * da, alt[2] - t0[2] * da];
  }
  let nrm = normalize(n0);
  for (let i = 0; i < n; i++) {
    const t = tangents[i];
    const d = dot(nrm, t);
    let cand: Vec3 = [nrm[0] - t[0] * d, nrm[1] - t[1] * d, nrm[2] - t[2] * d];
    if (length(cand) < 1e-6) {
      const alt: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const da = dot(alt, t);
      cand = [alt[0] - t[0] * da, alt[1] - t[1] * da, alt[2] - t[2] * da];
    }
    nrm = normalize(cand);
    framesN.push(nrm);
    framesB.push(normalize(cross(t, nrm)));
  }

  const ringCount = closed ? n + 1 : n;
  const atScale = (s: number): number => {
    const t = totalLen > 1e-12 ? s / totalLen : 0;
    return taperStart + (taperEnd - taperStart) * t;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  if (!ribbon) {
    const cols = rad + 1;
    const circ = TAU * radius;
    for (let r = 0; r < ringCount; r++) {
      const pi = r % n;
      const c = pts[pi];
      const N = framesN[pi], B = framesB[pi];
      const s = closed && r === n ? totalLen : arcLen[pi];
      const radAt = radius * atScale(s);
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * TAU;
        const ca = Math.cos(a), sa = Math.sin(a);
        const nx = N[0] * ca + B[0] * sa;
        const ny = N[1] * ca + B[1] * sa;
        const nz = N[2] * ca + B[2] * sa;
        positions.push(c[0] + nx * radAt, c[1] + ny * radAt, c[2] + nz * radAt);
        normals.push(nx, ny, nz);
        uvs.push((j / rad) * circ, s);
      }
    }
    const segs = closed ? n : n - 1;
    for (let r = 0; r < segs; r++) {
      const r0 = r * cols, r1 = (r + 1) * cols;
      for (let j = 0; j < rad; j++) {
        const a = r0 + j, b = r1 + j, c = r1 + j + 1, d = r0 + j + 1;
        pushTri(indices, positions, a, c, b);
        pushTri(indices, positions, a, d, c);
      }
    }
    if (!closed && caps) {
      const addCap = (ring: number, pointIndex: number, outward: 1 | -1): void => {
        const t = tangents[pointIndex];
        const c = pts[pointIndex];
        const base = positions.length / 3;
        const outN = [t[0] * outward, t[1] * outward, t[2] * outward];
        positions.push(c[0], c[1], c[2]);
        normals.push(outN[0], outN[1], outN[2]);
        uvs.push(circ + radius, radius + (outward === 1 ? totalLen + 2 * radius : 0));
        const N = framesN[pointIndex], B = framesB[pointIndex];
        for (let j = 0; j < rad; j++) {
          const src = (ring * cols + j) * 3;
          const px = positions[src], py = positions[src + 1], pz = positions[src + 2];
          positions.push(px, py, pz);
          normals.push(outN[0], outN[1], outN[2]);
          const dx = px - c[0], dy = py - c[1], dz = pz - c[2];
          uvs.push(circ + radius + dx * N[0] + dy * N[1] + dz * N[2], radius + dx * B[0] + dy * B[1] + dz * B[2]);
        }
        for (let j = 0; j < rad; j++) {
          const a = base + 1 + j;
          const b = base + 1 + ((j + 1) % rad);
          if (outward === 1) pushTri(indices, positions, base, a, b);
          else pushTri(indices, positions, base, b, a);
        }
      };
      addCap(0, 0, -1);
      addCap(n - 1, n - 1, 1);
    }
  } else if (thickness <= 1e-9) {
    // Flat single-sided ribbon: 2 columns (-B, +B), normal +N.
    const cols = 2;
    for (let r = 0; r < ringCount; r++) {
      const pi = r % n;
      const c = pts[pi];
      const N = framesN[pi], B = framesB[pi];
      const s = closed && r === n ? totalLen : arcLen[pi];
      const wAt = width * atScale(s);
      for (let j = 0; j < cols; j++) {
        const bSign = j === 0 ? -0.5 : 0.5;
        positions.push(c[0] + B[0] * wAt * bSign, c[1] + B[1] * wAt * bSign, c[2] + B[2] * wAt * bSign);
        normals.push(N[0], N[1], N[2]);
        uvs.push(bSign * width + width / 2, s);
      }
    }
    const segs = closed ? n : n - 1;
    for (let r = 0; r < segs; r++) {
      const r0 = r * cols, r1 = (r + 1) * cols;
      const a = r0, b = r1, c = r1 + 1, d = r0 + 1;
      pushTri(indices, positions, a, d, c);
      pushTri(indices, positions, a, c, b);
    }
  } else {
    // Closed rectangular ribbon: 4 corners + duplicated UV seam column = 5.
    const cols = 5;
    const nOff = [0.5, -0.5, -0.5, 0.5];
    const bOff = [0.5, 0.5, -0.5, -0.5];
    const perim = 2 * (width + thickness);
    const uCols = [0, width, width + thickness, 2 * width + thickness, perim];
    for (let r = 0; r < ringCount; r++) {
      const pi = r % n;
      const c = pts[pi];
      const N = framesN[pi], B = framesB[pi];
      const s = closed && r === n ? totalLen : arcLen[pi];
      const sc = atScale(s);
      const wAt = width * sc;
      const tAt = thickness * sc;
      for (let j = 0; j < cols; j++) {
        const k = j % 4;
        const nn = nOff[k], bb = bOff[k];
        positions.push(
          c[0] + N[0] * nn * tAt + B[0] * bb * wAt,
          c[1] + N[1] * nn * tAt + B[1] * bb * wAt,
          c[2] + N[2] * nn * tAt + B[2] * bb * wAt,
        );
        const cn = [N[0] * nn + B[0] * bb, N[1] * nn + B[1] * bb, N[2] * nn + B[2] * bb];
        const cnl = Math.hypot(cn[0], cn[1], cn[2]) || 1;
        normals.push(cn[0] / cnl, cn[1] / cnl, cn[2] / cnl);
        uvs.push(uCols[j], s);
      }
    }
    const segs = closed ? n : n - 1;
    for (let r = 0; r < segs; r++) {
      const r0 = r * cols, r1 = (r + 1) * cols;
      for (let j = 0; j < 4; j++) {
        const a = r0 + j, b = r1 + j, c = r1 + j + 1, d = r0 + j + 1;
        pushTri(indices, positions, a, d, c);
        pushTri(indices, positions, a, c, b);
      }
    }
    if (!closed && caps) {
      const addCap = (ring: number, pointIndex: number, outward: 1 | -1): void => {
        const t = tangents[pointIndex];
        const base = positions.length / 3;
        const outN = [t[0] * outward, t[1] * outward, t[2] * outward];
        const capUv: Array<[number, number]> = [
          [width, 0], [width, thickness], [0, thickness], [0, 0],
        ];
        for (let j = 0; j < 4; j++) {
          const src = (ring * cols + j) * 3;
          positions.push(positions[src], positions[src + 1], positions[src + 2]);
          normals.push(outN[0], outN[1], outN[2]);
          uvs.push(capUv[j][0] + perim, capUv[j][1] + (outward === 1 ? totalLen + thickness : 0));
        }
        if (outward === 1) {
          pushTri(indices, positions, base, base + 1, base + 2);
          pushTri(indices, positions, base, base + 2, base + 3);
        } else {
          pushTri(indices, positions, base, base + 2, base + 1);
          pushTri(indices, positions, base, base + 3, base + 2);
        }
      };
      addCap(0, 0, -1);
      addCap(n - 1, n - 1, 1);
    }
  }

  if (indices.length === 0) throw new Error("sweepCurve: curve produced no valid triangles (check points/taper)");
  return buildGeometry({ positions, normals, indices, uv: uvs }, true);
}
