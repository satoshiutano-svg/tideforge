import test from "node:test";
import assert from "node:assert/strict";
import {
  box, sphere, transformGeometry, evaluateRecipeSource, compileAsset, buildGlb,
  mirrorGeometry, arrayGeometry, solidifyGeometry, weldGeometry, subdivideGeometry, decimateGeometry, booleanGeometry,
  bendGeometry, twistGeometry, taperGeometry, shearGeometry, sweepCurve,
  type Geometry,
} from "../src/index.ts";

function checkGeometry(g: Geometry, label: string, closed = true): void {
  const vCount = g.positions.length / 3;
  assert.equal(g.positions.length % 3, 0, `${label}: positions`);
  assert.equal(g.indices.length % 3, 0, `${label}: indices`);
  assert.ok(vCount > 0 && g.indices.length > 0, `${label}: non-empty`);
  assert.ok(g.uv && g.uv.length === vCount * 2, `${label}: uv length`);
  assert.equal(g.tangents, undefined, `${label}: stale tangents dropped`);
  for (const arr of [g.positions, g.normals, g.uv!]) for (const n of arr) assert.ok(Number.isFinite(n), `${label}: finite`);
  for (let i = 0; i < g.indices.length; i++) {
    assert.ok(g.indices[i] >= 0 && g.indices[i] < vCount, `${label}: index range`);
  }
  for (let v = 0; v < vCount; v++) {
    const len = Math.hypot(g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]);
    assert.ok(Math.abs(len - 1) < 1e-2, `${label}: unit normal (${len})`);
  }
  if (closed) {
    let vol = 0;
    for (let i = 0; i < g.indices.length; i += 3) {
      const a = g.indices[i] * 3, b = g.indices[i + 1] * 3, c = g.indices[i + 2] * 3;
      const ax = g.positions[a], ay = g.positions[a + 1], az = g.positions[a + 2];
      const bx = g.positions[b], by = g.positions[b + 1], bz = g.positions[b + 2];
      const cx = g.positions[c], cy = g.positions[c + 1], cz = g.positions[c + 2];
      vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }
    assert.ok(vol > 0.001, `${label}: outward winding / positive volume (${vol})`);
  }
}

function bounds(g: Geometry): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], g.positions[i + k]);
      max[k] = Math.max(max[k], g.positions[i + k]);
    }
  }
  return { min, max };
}

test("mirrorGeometry mirrors, welds seam and stays outward", () => {
  const half = transformGeometry(box({ size: [1, 1, 1] }), { pos: [0.5, 0, 0] });
  const before = half.positions.slice();
  const mirrored = mirrorGeometry(half, "x");
  assert.deepEqual(half.positions, before, "input not mutated");
  checkGeometry(mirrored, "mirror");
  const b = bounds(mirrored);
  assert.ok(Math.abs(b.min[0] - -1) < 1e-4 && Math.abs(b.max[0] - 1) < 1e-4);
  assert.ok(mirrored.positions.length / 3 < half.positions.length / 3 * 2, "seam vertices merged");
  const unmerged = mirrorGeometry(half, "x", { merge: false });
  assert.equal(unmerged.positions.length / 3, half.positions.length / 3 * 2);
  assert.throws(() => mirrorGeometry(half, "w" as any), /axis/);
});

test("arrayGeometry repeats copies with offset, rotation and scale", () => {
  const b = box({ size: [1, 1, 1] });
  const arr = arrayGeometry(b, { count: 3, offset: [2, 0, 0] });
  checkGeometry(arr, "array");
  assert.equal(arr.indices.length, b.indices.length * 3);
  assert.ok(Math.abs(bounds(arr).min[0] - -0.5) < 1e-4 && Math.abs(bounds(arr).max[0] - 4.5) < 1e-4);
  const scaled = arrayGeometry(b, { count: 2, scale: 2 });
  assert.ok(Math.abs(bounds(scaled).max[1] - 1) < 1e-4);
  assert.throws(() => arrayGeometry(b, { count: 0 }), /count/);
});

test("solidifyGeometry makes a closed shell of a flat strip", () => {
  const sheet = transformGeometry(box({ size: [2, 0.2, 2] }), { pos: [0, 0.1, 0] });
  const shell = solidifyGeometry(sheet, 0.1);
  checkGeometry(shell, "solidify");
  assert.ok(bounds(shell).min[1] < bounds(sheet).min[1] + 1e-3);
});

test("weldGeometry merges coincident copies", () => {
  const b = box({ size: [1, 1, 1] });
  const copies = arrayGeometry(b, { count: 2, offset: [0, 0, 0] });
  const welded = weldGeometry(copies, 1e-5);
  checkGeometry(welded, "weld");
  assert.equal(welded.positions.length / 3, weldGeometry(b).positions.length / 3);
  assert.ok(welded.positions.length < copies.positions.length);
});

test("subdivideGeometry smooth and linear keep meshes valid", () => {
  const s = sphere({ radius: 0.5, widthSegments: 8, heightSegments: 6 });
  const fine = subdivideGeometry(s, 1, { smooth: true });
  checkGeometry(fine, "subdivide smooth");
  assert.ok(fine.indices.length > s.indices.length);
  assert.ok(Math.abs(bounds(fine).max[0] - 0.5) < 0.1);
  const linear = subdivideGeometry(s, 1, { smooth: false });
  checkGeometry(linear, "subdivide linear");
  assert.equal(linear.indices.length, s.indices.length * 4);
});

test("decimateGeometry reduces triangles deterministically within bounds", () => {
  const s = sphere({ radius: 0.5, widthSegments: 16, heightSegments: 10 });
  const triBefore = s.indices.length / 3;
  const low = decimateGeometry(s, { ratio: 0.5 });
  checkGeometry(low, "decimate");
  const triAfter = low.indices.length / 3;
  assert.ok(triAfter < triBefore && triAfter > triBefore * 0.2);
  assert.ok(Math.abs(bounds(low).max[0] - 0.5) < 0.1);
  const again = decimateGeometry(s, { ratio: 0.5 });
  assert.deepEqual(low.positions, again.positions);
  const target = decimateGeometry(s, { targetTriangles: 40 });
  assert.ok(target.indices.length / 3 <= 60);
});

test("booleanGeometry union, difference and intersect on overlapping boxes", () => {
  const a = box({ size: [1, 1, 1] });
  const b = transformGeometry(box({ size: [1, 1, 1] }), { pos: [0.5, 0, 0] });
  for (const op of ["union", "difference", "intersect"] as const) {
    const r = booleanGeometry(a, b, op);
    checkGeometry(r, `boolean ${op}`);
  }
});

test("deformers bend, twist, taper and shear transform positions + normals", () => {
  const cyl = transformGeometry(sphere({ radius: 0.5, widthSegments: 10, heightSegments: 8 }), { pos: [0, 1, 0] });
  const bent = bendGeometry(cyl, { axis: "y", angle: Math.PI / 3 });
  checkGeometry(bent, "bend");
  const twisted = twistGeometry(cyl, { axis: "y", angle: Math.PI / 2 });
  checkGeometry(twisted, "twist");
  const tapered = taperGeometry(cyl, { axis: "y", amount: 0.4 });
  checkGeometry(tapered, "taper");
  assert.ok(bounds(tapered).max[0] < bounds(cyl).max[0]);
  const sheared = shearGeometry(box({ size: [1, 1, 1] }), { axis: "y", amount: 0.5 });
  checkGeometry(sheared, "shear");
  assert.ok(Math.abs(bounds(sheared).max[1] - 0.75) < 1e-3);
  assert.throws(() => bendGeometry(cyl, { angle: NaN }), /finite/);
});

test("sweepCurve builds round tubes and ribbons", () => {
  const pts: [number, number, number][] = [[0, 0, 0], [0, 1, 0], [0.5, 2, 0]];
  const tube = sweepCurve(pts, { radius: 0.1, radialSegments: 6 });
  checkGeometry(tube, "sweep tube");
  const ribbon = sweepCurve(pts, { width: 0.4, thickness: 0.02 });
  checkGeometry(ribbon, "sweep ribbon");
  const flat = sweepCurve(pts, { width: 0.4 });
  checkGeometry(flat, "sweep flat ribbon", false);
  assert.throws(() => sweepCurve([], {}), /at least/);
});

test("shape ops are available inside recipes and compile deterministically", () => {
  const source = `
    import { defineAsset, part, box, at, arrayGeometry, taperGeometry } from "tideforge";
    export default defineAsset({
      name: "shape_demo",
      palette: { clay: { color: "#bb8866" } },
      build: () => [
        part("fence", arrayGeometry(taperGeometry(box({ size: [0.3, 1, 0.1] }), { axis: "y", amount: 0.5 }), { count: 3, offset: [0.5, 0, 0] }), "clay", at(0, 0.5, 0)),
      ],
    });`;
  const def = evaluateRecipeSource(source);
  const a = buildGlb(compileAsset(def)).glb;
  const b = buildGlb(compileAsset(def)).glb;
  assert.ok(a.length > 1000);
  assert.deepEqual(a, b);
});
