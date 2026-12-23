// Shared test helpers (no runtime dependencies).

import assert from "node:assert/strict";
import type { Geometry, TransformInput, Vec3 } from "../src/index.ts";
import { composeMatrix, normalMatrix, transformPoint, applyNormalMatrix } from "../src/core.ts";

/** Assert geometry hygiene: finite data, unit normals, valid non-degenerate triangles, winding agrees with normals. */
export function assertGeometryIntegrity(g: Geometry, label = "geometry"): void {
  const { positions: p, normals: n, indices: idx } = g;
  assert.equal(p.length % 3, 0, `${label}: positions must be a multiple of 3`);
  assert.equal(n.length, p.length, `${label}: normals must match positions length`);
  assert.equal(idx.length % 3, 0, `${label}: indices must be a multiple of 3`);
  const vc = p.length / 3;
  for (let i = 0; i < p.length; i++) assert.ok(Number.isFinite(p[i]), `${label}: non-finite position`);
  for (let i = 0; i < n.length; i += 3) {
    const len = Math.hypot(n[i], n[i + 1], n[i + 2]);
    assert.ok(Math.abs(len - 1) < 0.011, `${label}: normal at vertex ${i / 3} has length ${len.toFixed(4)}`);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const ia = idx[t] * 3, ib = idx[t + 1] * 3, ic = idx[t + 2] * 3;
    assert.ok(idx[t] < vc && idx[t + 1] < vc && idx[t + 2] < vc, `${label}: index out of range at tri ${t / 3}`);
    const ux = p[ib] - p[ia], uy = p[ib + 1] - p[ia + 1], uz = p[ib + 2] - p[ia + 2];
    const vx = p[ic] - p[ia], vy = p[ic + 1] - p[ia + 1], vz = p[ic + 2] - p[ia + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const area2 = Math.hypot(fx, fy, fz);
    assert.ok(area2 > 1e-11, `${label}: degenerate triangle ${t / 3}`);
    const nx = n[ia] + n[ib] + n[ic];
    const ny = n[ia + 1] + n[ib + 1] + n[ic + 1];
    const nz = n[ia + 2] + n[ib + 2] + n[ic + 2];
    const dot = (fx * nx + fy * ny + fz * nz) / area2;
    assert.ok(dot > 0, `${label}: triangle ${t / 3} winding disagrees with vertex normals (dot=${dot.toFixed(3)})`);
  }
}

/** Signed volume via the divergence theorem; positive for outward-wound closed meshes. */
export function signedVolume(g: Geometry): number {
  const p = g.positions;
  const idx = g.indices;
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2];
    const bx = p[b], by = p[b + 1], bz = p[b + 2];
    const cx = p[c], cy = p[c + 1], cz = p[c + 2];
    vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return vol;
}

export function geometryBounds(g: Geometry): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = g.positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/** Rotate a vector by a unit quaternion. */
export function rotateByQuat(q: [number, number, number, number], v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  // t = 2 * cross(q.xyz, v); v' = v + qw * t + cross(q.xyz, t)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

/** Transform geometry by a TRS and verify normals stay perpendicular to a transformed tangent. */
export function transformedTangentAndNormal(transform: TransformInput, tangent: Vec3, normal: Vec3): [Vec3, Vec3] {
  const m = composeMatrix(transform);
  const nm = normalMatrix(m);
  const t2 = transformPoint(m, tangent);
  const origin = transformPoint(m, [0, 0, 0]);
  const tDir: Vec3 = [t2[0] - origin[0], t2[1] - origin[1], t2[2] - origin[2]];
  const n2 = applyNormalMatrix(nm, normal);
  return [tDir, n2];
}
