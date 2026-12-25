// Consolidated unit tests: core, geometry, scene, formats, checks, render, recipe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  DEG,
  TAU,
  add,
  applyNormalMatrix,
  composeMatrix,
  cross,
  dot,
  length,
  normalize,
  normalMatrix,
  quatFromEulerXYZ,
  quatFromTo,
  quatMultiply,
  sub,
  transformDirection,
  transformPoint,
  type Quat,
  type Vec3,
  box,
  cone,
  cylinder,
  extrude,
  flatFaces,
  flatGeometry,
  lathe,
  loft,
  mergeGeometries,
  smoothNormals,
  sphere,
  torus,
  transformGeometry,
  triangleCount,
  triangulatePolygon,
  tube,
  vertexCount,
  type Geometry,
  at,
  compileAsset,
  defineAsset,
  group,
  isAssetDef,
  part,
  place,
  type AssetDef,
  buildGlb,
  readGlb,
  validateGlbStructure,
  runChecks,
  type SceneChild,
  encodePng,
  quatLookAt,
  renderHero,
  renderTurnaroundSheet,
  renderView,
  renderViewPrepared,
  prepareScene,
  renderViewsTile,
  composeViewsSheet,
  VIEW_ANGLES,
  VIEW_MODES,
  viewsTileSize,
  viewsTotalSize,
  loadRecipe,
} from "../src/index.ts";
import { rotateByQuat, transformedTangentAndNormal, assertGeometryIntegrity, geometryBounds, signedVolume } from "./helpers.ts";

// ===== math =====
function close(actual: number, expected: number, eps = 1e-6): void {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);
}

function closeVec(actual: Vec3, expected: Vec3, eps = 1e-5): void {
  for (let i = 0; i < 3; i++) close(actual[i], expected[i], eps);
}

test("vector helpers", () => {
  closeVec(add([1, 2, 3], [4, 5, 6]), [5, 7, 9]);
  closeVec(sub([1, 2, 3], [4, 5, 6]), [-3, -3, -3]);
  close(dot([1, 2, 3], [4, -5, 6]), 12);
  closeVec(cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  close(length([3, 4, 12]), 13);
  closeVec(normalize([0, 0, 5]), [0, 0, 1]);
  close(TAU, Math.PI * 2);
  close(DEG * 180, Math.PI);
});

test("quatFromEulerXYZ matches the Euler XYZ rotation matrix", () => {
  const cases: Vec3[] = [
    [0, 0, 0],
    [0.4, 0, 0],
    [0, 0.9, 0],
    [0, 0, -1.2],
    [0.3, -0.7, 1.1],
    [-1.4, 0.2, 0.6],
  ];
  const vecs: Vec3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0.3, -0.8, 0.5],
  ];
  for (const rot of cases) {
    const q = quatFromEulerXYZ(rot);
    const len = Math.hypot(q[0], q[1], q[2], q[3]);
    close(len, 1, 1e-9);
    const m = composeMatrix({ rot });
    for (const v of vecs) {
      const byMatrix = transformDirection(m, v);
      const byQuat = rotateByQuat(q, v);
      closeVec(byQuat, byMatrix, 1e-5);
    }
  }
});

test("quatMultiply applies the right-hand rotation first", () => {
  const rx = quatFromEulerXYZ([Math.PI / 2, 0, 0]);
  const ry = quatFromEulerXYZ([0, Math.PI / 2, 0]);
  const q = quatMultiply(ry, rx);
  // Rx maps +Y -> +Z, then Ry maps +Z -> +X.
  closeVec(rotateByQuat(q, [0, 1, 0]), [1, 0, 0], 1e-6);
  const q2 = quatMultiply(rx, ry);
  // Ry maps +Y -> +Y, then Rx maps +Y -> +Z.
  closeVec(rotateByQuat(q2, [0, 1, 0]), [0, 0, 1], 1e-6);
});

test("quatFromTo rotates one direction onto another", () => {
  const pairs: Array<[Vec3, Vec3]> = [
    [[1, 0, 0], [0, 1, 0]],
    [[0, 1, 0], [0, 0, -1]],
    [[1, 1, 0], [-1, 2, 1]],
    [[0, 0, 1], [0, 0, -1]],
  ];
  for (const [from, to] of pairs) {
    const q: Quat = quatFromTo(from, to);
    closeVec(rotateByQuat(q, normalize(from)), normalize(to), 1e-5);
  }
});

test("composeMatrix applies scale, then rotation, then translation", () => {
  const m = composeMatrix({ pos: [1, 2, 3], rot: [0, 0, Math.PI / 2], scale: 2 });
  closeVec(transformPoint(m, [1, 0, 0]), [1, 4, 3], 1e-6);
  closeVec(transformPoint(m, [0, 0, 1]), [1, 2, 5], 1e-6);
  const m2 = composeMatrix({ pos: [5, 0, 0], scale: [2, 3, 4] });
  closeVec(transformPoint(m2, [1, 1, 1]), [7, 3, 4], 1e-6);
});

test("normalMatrix keeps normals perpendicular under non-uniform scale and rotation", () => {
  const transform = { rot: [0.4, -0.8, 0.3] as Vec3, scale: [2, 1, 0.5] as Vec3 };
  const tangent: Vec3 = [1, 0.5, -0.25];
  const normal = normalize(cross(tangent, [0.3, -1, 0.2]));
  close(dot(tangent, normal), 0, 1e-9);
  const [t2, n2] = transformedTangentAndNormal(transform, tangent, normal);
  close(dot(t2, n2), 0, 1e-5);
  const m = composeMatrix(transform);
  const nm = normalMatrix(m);
  const direct = applyNormalMatrix(nm, normal);
  closeVec(direct, n2, 1e-6);
  close(Math.hypot(...direct), 1, 1e-6);
  // Normals are not simply rotated when scale is non-uniform.
  const naive = transformDirection(m, normal);
  assert.ok(dot(n2, naive) < 0.999);
});

// ===== geometry =====
function assertClosedSolid(g: Geometry, label: string): void {
  assertGeometryIntegrity(g, label);
  assert.ok(signedVolume(g) > 0, `${label}: closed solid must have positive signed volume`);
}

test("box: sharp and bevelled", () => {
  const sharp = box({ size: [2, 3, 4] });
  assertGeometryIntegrity(sharp, "box");
  assert.equal(triangleCount(sharp), 12);
  assertClosedSolid(sharp, "box");
  assert.ok(Math.abs(signedVolume(sharp) - 24) < 1e-5);
  const b = geometryBounds(sharp);
  assert.deepEqual(b.min, [-1, -1.5, -2]);
  assert.deepEqual(b.max, [1, 1.5, 2]);

  const bevelled = box({ size: [2, 3, 4], bevel: 0.1 });
  assertGeometryIntegrity(bevelled, "box bevel");
  assert.equal(triangleCount(bevelled), 44);
  assertClosedSolid(bevelled, "box bevel");
  assert.ok(signedVolume(bevelled) < 24 && signedVolume(bevelled) > 23);
  assert.throws(() => box({ size: [0, 1, 1] }), /positive/);
});

test("cylinder and cone", () => {
  const c = cylinder({ radius: 1, height: 2, segments: 16 });
  assertGeometryIntegrity(c, "cylinder");
  assertClosedSolid(c, "cylinder");
  assert.ok(Math.abs(signedVolume(c) - Math.PI * 2) < 0.35);
  const tapered = cylinder({ radiusTop: 0.3, radiusBottom: 0.8, height: 1.5, segments: 12, flat: true });
  assertGeometryIntegrity(tapered, "tapered cylinder");
  assertClosedSolid(tapered, "tapered cylinder");
  const k = cone({ radius: 1, height: 2, segments: 16 });
  assertGeometryIntegrity(k, "cone");
  assertClosedSolid(k, "cone");
  assert.ok(Math.abs(signedVolume(k) - (Math.PI * 2) / 3) < 0.15);
  const open = cylinder({ radius: 1, height: 1, cap: false });
  assertGeometryIntegrity(open, "open cylinder");
  assert.throws(() => cylinder({ radius: 0, height: 1 }), /at least one radius/);
});

test("sphere", () => {
  const s = sphere({ radius: 1, widthSegments: 24, heightSegments: 16 });
  assertGeometryIntegrity(s, "sphere");
  assertClosedSolid(s, "sphere");
  assert.ok(Math.abs(signedVolume(s) - (4 / 3) * Math.PI) < 0.25);
  const half = sphere({ radius: 1, widthSegments: 12, heightSegments: 6, phiLength: Math.PI });
  assertGeometryIntegrity(half, "hemisphere");
});

test("torus has outward winding", () => {
  const t = torus({ radius: 1, tube: 0.25, radialSegments: 12, tubularSegments: 24 });
  assertGeometryIntegrity(t, "torus");
  assertClosedSolid(t, "torus");
  const expected = 2 * Math.PI * Math.PI * 1 * 0.25 * 0.25;
  assert.ok(Math.abs(signedVolume(t) - expected) < expected * 0.12, `torus volume ${signedVolume(t)} vs ${expected}`);
  const arc = torus({ radius: 1, tube: 0.1, arc: Math.PI });
  assertGeometryIntegrity(arc, "torus arc");
});

test("lathe: cannon barrel profile closes and is outward", () => {
  const profile: Array<[number, number]> = [
    [0, -0.45],
    [0.09, -0.42],
    [0.17, 0.05],
    [0.135, 0.65],
    [0.155, 0.82],
    [0.125, 0.95],
    [0.075, 0.95],
    [0.06, 0.5],
    [0, 0.46],
  ];
  const g = lathe({ profile, segments: 14 });
  assertGeometryIntegrity(g, "lathe");
  assertClosedSolid(g, "lathe");
  // Reversed profile order should produce the same solid.
  const rev = lathe({ profile: [...profile].reverse(), segments: 14 });
  assertGeometryIntegrity(rev, "lathe reversed");
  assert.ok(Math.abs(signedVolume(g) - signedVolume(rev)) < 1e-6);
  assert.throws(() => lathe({ profile: [[1, 0]] }), /at least 2/);
});

test("extrude simple and concave polygons", () => {
  const square = extrude({ points: [[-1, -1], [1, -1], [1, 1], [-1, 1]], depth: 2 });
  assertGeometryIntegrity(square, "extrude square");
  assertClosedSolid(square, "extrude square");
  assert.ok(Math.abs(signedVolume(square) - 8) < 1e-5);

  const lShape: Array<[number, number]> = [
    [0, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [1, 2],
    [0, 2],
  ];
  const l = extrude({ points: lShape, depth: 1 });
  assertGeometryIntegrity(l, "extrude L");
  assertClosedSolid(l, "extrude L");
  assert.ok(Math.abs(signedVolume(l) - 3) < 1e-5);
  const tris = triangulatePolygon(lShape);
  assert.equal(tris.length, (lShape.length - 2) * 3);
  assert.throws(() => extrude({ points: [[0, 0], [1, 1], [2, 2]], depth: 1 }), /polygon|triangulation/);
});

test("loft: square prism and tapered hull sections", () => {
  const square = (h: number): Array<[number, number]> => [[-h, -h], [-h, h], [h, h], [h, -h]];
  // Build sections with counter-clockwise winding to also exercise orientation logic.
  const ccw = (h: number): Array<[number, number]> => [[-h, -h], [h, -h], [h, h], [-h, h]];
  const prism = loft({
    sections: [
      { z: 0, points: ccw(1) },
      { z: 3, points: ccw(1) },
    ],
    cap: true,
  });
  assertGeometryIntegrity(prism, "loft prism");
  assertClosedSolid(prism, "loft prism");
  assert.ok(Math.abs(signedVolume(prism) - 12) < 1e-5);

  const hull = loft({
    sections: [
      { z: -2, points: ccw(1) },
      { z: 0, points: ccw(2) },
      { z: 2, points: ccw(0.5) },
    ],
    smooth: true,
  });
  assertGeometryIntegrity(hull, "loft hull");
  assertClosedSolid(hull, "loft hull");
  // Input winding is normalised, clockwise input yields the same solid.
  const prismCW = loft({
    sections: [
      { z: 0, points: square(1) },
      { z: 3, points: square(1) },
    ],
  });
  assert.ok(Math.abs(signedVolume(prismCW) - 12) < 1e-5);
  assert.throws(
    () =>
      loft({
        sections: [
          { z: 0, points: ccw(1) },
          { z: 1, points: [[0, 0], [1, 0], [1, 1]] },
        ],
      }),
    /same number of points/,
  );
});

test("tube along a polyline is a closed outward mesh with caps", () => {
  const g = tube({ points: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 1.5, 0.5]], radius: 0.1, radialSegments: 8 });
  assertGeometryIntegrity(g, "tube");
  assertClosedSolid(g, "tube");
  const loop = tube({
    points: [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]],
    radius: 0.05,
    radialSegments: 6,
    closed: true,
  });
  assertGeometryIntegrity(loop, "tube closed");
  const open = tube({ points: [[0, 0, 0], [0, 2, 0]], radius: 0.1, caps: false });
  assertGeometryIntegrity(open, "tube no caps");
  assert.equal(vertexCount(open), 18); // 2 rings x (8 radial + 1 UV seam)
  void g;
});

test("flatFaces orients against the supplied center and flatGeometry recomputes normals", () => {
  const faces = [
    [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]],
  ] as [number, number, number][][];
  // Winding gives +Z normal; center above flips the face so it faces -Z.
  const up = flatFaces(faces);
  assertGeometryIntegrity(up, "flatFaces default");
  const nUp = up.normals;
  assert.ok(nUp[2] > 0.99);
  const flipped = flatFaces(faces, [0.5, 0.5, 10]);
  assertGeometryIntegrity(flipped, "flatFaces flipped");
  assert.ok(flipped.normals[2] < -0.99);

  const triPos = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  const flat = flatGeometry(triPos, [0, 1, 2]);
  assertGeometryIntegrity(flat, "flatGeometry");
  assert.ok(flat.normals[2] > 0.99);
  const smooth = smoothNormals(triPos, [0, 1, 2]);
  assert.equal(smooth.length, 9);
  assert.ok(Math.abs(Math.hypot(smooth[0], smooth[1], smooth[2]) - 1) < 1e-6);
});

test("mergeGeometries and transformGeometry", () => {
  const a = box({ size: [2, 2, 2] });
  const b = transformGeometry(box({ size: [1, 1, 1] }), { pos: [3, 0, 0] });
  const merged = mergeGeometries([a, b]);
  assertGeometryIntegrity(merged, "merged");
  assert.equal(triangleCount(merged), triangleCount(a) + triangleCount(b));
  assertClosedSolid(merged, "merged");
  const mb = geometryBounds(merged);
  assert.deepEqual(mb.min, [-1, -1, -1]);
  assert.deepEqual(mb.max, [3.5, 1, 1]);

  const scaled = transformGeometry(box({ size: [1, 1, 1] }), { pos: [1, 2, 3], rot: [0, 0, Math.PI / 2], scale: [2, 1, 1] });
  assertGeometryIntegrity(scaled, "transformed");
  assertClosedSolid(scaled, "transformed");
  const sb = geometryBounds(scaled);
  assert.ok(Math.abs(sb.min[0] - 0.5) < 1e-5 && Math.abs(sb.max[0] - 1.5) < 1e-5);
  assert.ok(Math.abs(sb.min[1] - 1) < 1e-5 && Math.abs(sb.max[1] - 3) < 1e-5);
  assert.ok(Math.abs(sb.min[2] - 2.5) < 1e-5 && Math.abs(sb.max[2] - 3.5) < 1e-5);
});

// ===== scene =====
function cubeAsset(): AssetDef {
  return defineAsset({
    name: "cube",
    palette: {
      red: { color: "#ff0000", roughness: 0.5, metallic: 0.25 },
      redCopy: { color: "#ff0000", roughness: 0.5, metallic: 0.25 },
    },
    budget: { triangles: 100, bytes: 50_000, parts: 10, maxDimension: 5 },
    build: () =>
      group("root", [
        part("cube_a", box({ size: [2, 2, 2] }), "red"),
        part("cube_b", box({ size: [1, 1, 1] }), "redCopy"),
      ]),
  });
}

test("defineAsset validates name and build", () => {
  assert.throws(() => defineAsset({ name: "bad name", build: () => [] }), /name must match/);
  assert.throws(() => defineAsset({ name: "ok", build: null as unknown as () => [] }), /build must be a function/);
  const a = defineAsset({ name: "ok", build: () => part("p", box({ size: [1, 1, 1] }), "#ffffff") });
  assert.equal(isAssetDef(a), true);
  assert.equal(isAssetDef({ name: "ok" }), false);
});

test("compileAsset bakes transforms, bounds and stats", () => {
  const spec = defineAsset({
    name: "nested",
    title: "Nested",
    palette: { wood: { color: "#734a2b" } },
    budget: { triangles: 100, bytes: 50_000, parts: 10, maxDimension: 5 },
    build: () =>
      group(
        "outer",
        [
          part("peg", box({ size: [2, 2, 2] }), "wood", { pos: [1, 0, 0] }),
          group("inner", [part("ball", sphere({ radius: 1 }), "wood", { pos: [0, 3, 0] })], {
            pos: [0, 0, 5],
            scale: 0.5,
          }),
        ],
        { pos: [10, 0, 0], rot: [0, 0, Math.PI / 2] },
      ),
  });
  const asset = compileAsset(spec);
  assert.equal(asset.name, "nested");
  assert.equal(asset.title, "Nested");
  assert.equal(asset.units, "meters");
  assert.equal(asset.stats.parts, 2);
  // root(1) + outer(1) + peg(1) + inner(1) + ball(1) = 5 nodes
  assert.equal(asset.stats.nodes, 5);
  assert.equal(asset.stats.materials, 1);
  assert.equal(asset.stats.drawCalls, 2);

  // peg centre: outer pos (10,0,0) + Rz90 * (1,0,0) = (10,1,0); box half extent 1 rotated -> x in [9,11], y in [0,2], z in [-1,1].
  // ball: inner scale 0.5 and pos z+5 -> local (0, 1.5, 5); Rz90 -> (-1.5, 0, 5); + (10,0,0) -> (8.5, 0, 5), radius 0.5.
  // Combined: x [8, 11], y [-0.5, 2], z [-1, 5.5].
  const b = asset.bounds;
  assert.ok(Math.abs(b.min[0] - 8.0) < 1e-5);
  assert.ok(Math.abs(b.max[0] - 11.0) < 1e-5);
  assert.ok(Math.abs(b.min[1] - -0.5) < 1e-5);
  assert.ok(Math.abs(b.max[1] - 2.0) < 1e-5);
  assert.ok(Math.abs(b.min[2] - -1.0) < 1e-5);
  assert.ok(Math.abs(b.max[2] - 5.5) < 1e-5);

  const ball = asset.parts[1];
  assert.equal(ball.name, "ball");
  assert.equal(ball.path, "nested/outer/inner/ball");
  assert.equal(asset.budget.maxDimension, 5);
});

test("material resolution, dedupe and inline materials", () => {
  const asset = compileAsset(cubeAsset());
  assert.equal(asset.materials.length, 1, "identical palette entries dedupe to one material");
  assert.equal(asset.materials[0].name, "red");
  assert.equal(asset.materials[0].colorHex, "#ff0000");
  assert.ok(Math.abs(asset.materials[0].linear[0] - 1) < 1e-9);

  const inline = compileAsset(
    defineAsset({
      name: "inline",
      palette: { wood: { color: "#734a2b" } },
      build: () => [
        part("a", box({ size: [1, 1, 1] }), { color: "#112233", roughness: 0.3 }),
        part("b", box({ size: [1, 1, 1] }), { color: "#112233", roughness: 0.3 }),
        part("c", box({ size: [1, 1, 1] }), "wood"),
        part("d", box({ size: [1, 1, 1] }), { color: "#734a2b", roughness: 0.78 }),
      ],
    }),
  );
  assert.equal(inline.materials.length, 2);
  const names = inline.materials.map((m) => m.name).sort();
  assert.deepEqual(names, ["mat_112233", "wood"]);
  assert.equal(inline.parts[3].material, inline.materials.findIndex((m) => m.name === "wood"));

  const emissive = compileAsset(
    defineAsset({
      name: "glow",
      palette: {
        glass: { color: "#ffd58a", alpha: 0.8, emissive: "#ffa33b", emissiveStrength: 1.5, doubleSided: true },
      },
      build: () => [part("p", box({ size: [1, 1, 1] }), "glass")],
    }),
  );
  const m = emissive.materials[0];
  assert.equal(m.emissiveHex, "#ffa33b");
  assert.equal(m.emissiveStrength, 1.5);
  assert.equal(m.alpha, 0.8);
  assert.equal(m.doubleSided, true);
  assert.ok(Math.abs(m.roughness - 0.78) < 1e-9);
  assert.equal(m.metallic, 0);
});

test("compile errors are actionable", () => {
  const dup = defineAsset({
    name: "dup",
    palette: { wood: { color: "#734a2b" } },
    build: () => [part("same", box({ size: [1, 1, 1] }), "wood"), part("same", box({ size: [1, 1, 1] }), "wood")],
  });
  assert.throws(() => compileAsset(dup), /Duplicate node name "same".*unique name/);

  const unknown = defineAsset({
    name: "unknown",
    palette: { wood: { color: "#734a2b" } },
    build: () => [part("p", box({ size: [1, 1, 1] }), "steel")],
  });
  assert.throws(() => compileAsset(unknown), /unknown palette material "steel" \(palette has: wood\)/);

  const empty = defineAsset({ name: "empty", build: () => [] });
  assert.throws(() => compileAsset(empty), /returned no nodes/);

  const badMat = defineAsset({
    name: "badmat",
    build: () => [part("p", box({ size: [1, 1, 1] }), { roughness: 0.5 } as never)],
  });
  assert.throws(() => compileAsset(badMat), /missing "color"/);

  const badBg = defineAsset({
    name: "badbg",
    background: "not-a-color",
    build: () => [part("p", box({ size: [1, 1, 1] }), { color: "#ffffff" })],
  });
  assert.throws(() => compileAsset(badBg), /background/);
});

test("at and place helpers clone nodes with transforms", () => {
  const node = part("p", box({ size: [1, 1, 1] }), { color: "#ffffff" }, { pos: [1, 0, 0] });
  const moved = at(node, { pos: [5, 5, 5] });
  const placed = place(node, { pos: [2, 2, 2] });
  assert.deepEqual(node.transform, { pos: [1, 0, 0] }, "original untouched");
  assert.deepEqual(moved.transform, { pos: [5, 5, 5] });
  assert.deepEqual(placed.transform, { pos: [2, 2, 2] });

  // Non-uniform scale still reports unit normals via normalMatrix for compile checks.
  const squashed = compileAsset(
    defineAsset({
      name: "squashed",
      build: () => [part("p", box({ size: [1, 1, 1] }), { color: "#ffffff" }, { scale: [3, 0.5, 1] })],
    }),
  );
  assert.ok(Math.abs(squashed.bounds.size[0] - 3) < 1e-6);
  assert.ok(Math.abs(squashed.bounds.size[1] - 0.5) < 1e-6);
});

// ===== glb =====
function demoAsset() {
  return compileAsset(
    defineAsset({
      name: "demo",
      palette: {
        grey: { color: "#808080", roughness: 0.6, metallic: 0.4 },
        glow: {
          color: "#ffd58a",
          roughness: 0.2,
          metallic: 0.05,
          emissive: "#ffa33b",
          emissiveStrength: 1.5,
          alpha: 0.75,
          doubleSided: true,
        },
      },
      build: () =>
        group(
          "body",
          [
            part("base", box({ size: [2, 1, 2] }), "grey", { pos: [0, 0.5, 0] }),
            part("lamp", box({ size: [0.5, 0.5, 0.5] }), "glow", { pos: [0, 1.25, 0] }),
          ],
          { pos: [1, 0, 0] },
        ),
    }),
  );
}

test("GLB container and glTF document are valid", () => {
  const asset = demoAsset();
  const built = buildGlb(asset);
  const glb = built.glb;
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  assert.equal(view.getUint32(0, true), 0x46546c67); // "glTF"
  assert.equal(view.getUint32(4, true), 2);
  assert.equal(view.getUint32(8, true), glb.byteLength);
  assert.equal(glb.byteLength % 4, 0);

  const parsed = readGlb(glb);
  assert.equal(parsed.version, 2);
  const doc = parsed.json;
  assert.equal(doc.asset.version, "2.0");
  assert.ok(doc.asset.generator.startsWith("tideforge "));
  assert.equal(doc.scene, 0);
  assert.equal(doc.scenes[0].name, "demo");
  assert.deepEqual(doc.scenes[0].nodes, [0]);
  assert.equal(doc.nodes[0].name, "demo");
  assert.equal(doc.nodes[0].mesh, undefined);

  // Node hierarchy: root(0) -> body(1) -> base(2), lamp(3)
  assert.equal(doc.nodes[1].name, "body");
  assert.deepEqual(doc.nodes[1].translation, [1, 0, 0]);
  assert.deepEqual(doc.nodes[1].children, [2, 3]);
  assert.equal(doc.nodes[2].name, "base");
  assert.equal(doc.nodes[2].mesh, 0);
  assert.deepEqual(doc.nodes[2].translation, [0, 0.5, 0]);
  assert.equal(doc.nodes[3].mesh, 1);
  assert.deepEqual(doc.meshes.map((m) => m.name), ["base", "lamp"]);

  // Geometry accessors match compiled parts.
  assert.equal(doc.meshes.length, 2);
  assert.equal(doc.accessors.length, 8); // pos + normal + uv + indices per mesh
  const basePos = doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION];
  assert.equal(basePos.count, asset.parts[0].geometry.positions.length / 3);
  assert.deepEqual(basePos.min, [-1, -0.5, -1]);
  assert.deepEqual(basePos.max, [1, 0.5, 1]);
  const idxAcc = doc.accessors[doc.meshes[0].primitives[0].indices];
  assert.equal(idxAcc.componentType, 5123); // u16
  assert.equal(idxAcc.count, 36);

  const report = validateGlbStructure(glb);
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.equal(parsed.bin.byteLength, doc.buffers[0].byteLength);
});

test("materials export linear PBR factors, alpha, double-sided and emissive strength", () => {
  const built = buildGlb(demoAsset());
  const mats = built.json.materials;
  assert.equal(mats.length, 2);
  const grey = mats[0];
  assert.equal(grey.name, "grey");
  assert.equal(grey.pbrMetallicRoughness.metallicFactor, 0.4);
  assert.equal(grey.pbrMetallicRoughness.roughnessFactor, 0.6);
  // #808080 (sRGB 128/255 ~ 0.50196) -> linear ~ 0.21586
  const expected = Math.pow((128 / 255 + 0.055) / 1.055, 2.4);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(grey.pbrMetallicRoughness.baseColorFactor[i] - expected) < 1e-4);
  assert.equal(grey.pbrMetallicRoughness.baseColorFactor[3], 1);
  assert.equal(grey.alphaMode, undefined);
  assert.equal(grey.doubleSided, undefined);

  const glow = mats[1];
  assert.equal(glow.alphaMode, "BLEND");
  assert.equal(glow.doubleSided, true);
  assert.ok(glow.emissiveFactor);
  assert.ok(glow.emissiveFactor![0] > glow.emissiveFactor![2], "warm emissive colour");
  assert.deepEqual(glow.extensions, { KHR_materials_emissive_strength: { emissiveStrength: 1.5 } });
  assert.deepEqual(built.json.extensionsUsed, ["KHR_materials_emissive_strength"]);
});

test("emissiveStrength <= 1 does not emit the strength extension", () => {
  const asset = compileAsset(
    defineAsset({
      name: "simple_glow",
      palette: { g: { color: "#ffffff", emissive: "#ff8800", emissiveStrength: 0.9 } },
      build: () => [part("p", box({ size: [1, 1, 1] }), "g")],
    }),
  );
  const built = buildGlb(asset);
  assert.equal(built.json.materials[0].extensions, undefined);
  assert.equal(built.json.extensionsUsed, undefined);
});

test("large vertex counts use uint32 indices", () => {
  const count = 65_537; // > 65536
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = i * 0.001;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = 0;
    normals[i * 3 + 2] = 1;
  }
  const geometry: Geometry = {
    positions,
    normals,
    indices: new Uint32Array([0, 1, count - 1]),
  };
  const asset = compileAsset(
    defineAsset({
      name: "big",
      palette: { m: { color: "#ffffff" } },
      build: () => [part("p", geometry, "m")],
    }),
  );
  const built = buildGlb(asset);
  const prim = built.json.meshes[0].primitives[0];
  const idxAcc = built.json.accessors[prim.indices];
  assert.equal(idxAcc.componentType, 5125);
  assert.equal(idxAcc.count, 3);
  assert.equal(validateGlbStructure(built.glb).ok, true);
});

test("readGlb and validateGlbStructure reject malformed data", () => {
  const good = buildGlb(demoAsset()).glb;

  assert.throws(() => readGlb(new Uint8Array(4)), /too small/);
  const badMagic = good.slice();
  badMagic[0] = 0;
  assert.throws(() => readGlb(badMagic), /magic/);
  const badLength = good.slice();
  new DataView(badLength.buffer).setUint32(8, 12, true);
  assert.throws(() => readGlb(badLength), /length mismatch/);
  const truncated = good.slice(0, good.byteLength - 8);
  assert.throws(() => readGlb(truncated), /length mismatch/);
  const report = validateGlbStructure(truncated);
  assert.equal(report.ok, false);
  assert.ok(report.errors.length > 0);
});

// ===== checks =====
function assetDef(overrides: Partial<AssetDef> = {}, node?: SceneChild): AssetDef {
  return defineAsset({
    name: "check_me",
    palette: { wood: { color: "#8a5a32" } },
    build: () => node ?? [part("p", box({ size: [2, 2, 2] }), "wood")],
    ...overrides,
  });
}

test("clean asset passes every check", () => {
  const asset = compileAsset(assetDef({ budget: { triangles: 100, bytes: 100_000, parts: 10 } }));
  const glb = buildGlb(asset).glb;
  const results = runChecks(asset, glb);
  assert.deepEqual(results.map((c) => c.id), ["geometry", "bounds", "triangle-budget", "byte-budget", "part-budget", "glb-structure"]);
  for (const c of results) assert.equal(c.ok, true, `${c.id}: ${c.detail}`);
  assert.match(results[0].detail, /1 parts, 12 triangles/);
  assert.match(results[5].detail, /valid glTF 2\.0 binary/);
});

test("budget checks fail with specific ids and keep other checks passing", () => {
  const asset = compileAsset(
    assetDef({
      budget: { triangles: 6, bytes: 100, parts: 0, maxDimension: 1 },
      build: () => [
        part("a", box({ size: [2, 2, 2] }), "wood"),
        part("b", box({ size: [1, 1, 1] }), "wood", { pos: [3, 0, 0] }),
      ],
    }),
  );
  const glb = buildGlb(asset).glb;
  const results = runChecks(asset, glb);
  const byId = new Map(results.map((c) => [c.id, c]));
  assert.equal(byId.get("geometry")?.ok, true);
  assert.equal(byId.get("bounds")?.ok, true);
  assert.equal(byId.get("glb-structure")?.ok, true);
  assert.equal(byId.get("triangle-budget")?.ok, false);
  assert.match(byId.get("triangle-budget")!.detail, /24 \/ 6/);
  assert.equal(byId.get("byte-budget")?.ok, false);
  assert.equal(byId.get("part-budget")?.ok, false);
  assert.equal(byId.get("max-dimension")?.ok, false);
  assert.match(byId.get("max-dimension")!.detail, /max dimension/);
});

test("geometry check catches non-unit normals, degenerate triangles and bad indices", () => {
  const base = box({ size: [1, 1, 1] });
  const badNormal: Geometry = {
    positions: base.positions,
    normals: new Float32Array(base.normals),
    indices: base.indices,
  };
  badNormal.normals[0] = 2.5;
  const a1 = compileAsset(assetDef({}, [part("p", badNormal, "wood")]));
  const r1 = runChecks(a1, buildGlb(a1).glb);
  assert.equal(r1.find((c) => c.id === "geometry")?.ok, false);
  assert.match(r1.find((c) => c.id === "geometry")!.detail, /non-unit normal/);

  const collapsed = box({ size: [1, 1, 1] });
  // Collapse two vertices of the first triangle so it has zero area.
  const idx = collapsed.indices[1];
  collapsed.positions[idx * 3] = collapsed.positions[0];
  collapsed.positions[idx * 3 + 1] = collapsed.positions[1];
  collapsed.positions[idx * 3 + 2] = collapsed.positions[2];
  const a2 = compileAsset(assetDef({}, [part("p", collapsed, "wood")]));
  const r2 = runChecks(a2, buildGlb(a2).glb);
  assert.equal(r2.find((c) => c.id === "geometry")?.ok, false);
  assert.match(r2.find((c) => c.id === "geometry")!.detail, /degenerate/);
});

/** Rebuild a GLB container after mutating its JSON chunk (for tamper tests). */
function repackGlb(glb: Uint8Array, mutate: (json: any) => void): Uint8Array {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const jsonLen = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  const binHeader = 20 + jsonLen;
  const binLen = view.getUint32(binHeader, true);
  const bin = glb.subarray(binHeader + 8, binHeader + 8 + binLen);
  mutate(json);
  const raw = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (raw.byteLength % 4)) % 4;
  const jsonPadded = raw.byteLength + pad;
  const total = 12 + 8 + jsonPadded + 8 + binLen;
  const out = new Uint8Array(total);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, 0x46546c67, true);
  ov.setUint32(4, 2, true);
  ov.setUint32(8, total, true);
  ov.setUint32(12, jsonPadded, true);
  ov.setUint32(16, 0x4e4f534a, true);
  out.set(raw, 20);
  out.fill(0x20, 20 + raw.byteLength, 20 + jsonPadded);
  const newBinHeader = 20 + jsonPadded;
  ov.setUint32(newBinHeader, binLen, true);
  ov.setUint32(newBinHeader + 4, 0x004e4942, true);
  out.set(bin, newBinHeader + 8);
  return out;
}

test("validateGlbStructure detects structural tampering", () => {
  const asset = compileAsset(assetDef());
  const built = buildGlb(asset);
  assert.equal(validateGlbStructure(built.glb).ok, true);

  // Point the mesh at a non-existent index accessor.
  const badIndex = repackGlb(built.glb, (json) => {
    json.meshes[0].primitives[0].indices = 999;
  });
  const r1 = validateGlbStructure(badIndex);
  assert.equal(r1.ok, false);
  assert.match(r1.errors.join("; "), /missing indices accessor/);

  // Flip the mode to triangle-strip.
  const badMode = repackGlb(built.glb, (json) => {
    json.meshes[0].primitives[0].mode = 5;
  });
  assert.equal(validateGlbStructure(badMode).ok, false);
  assert.match(validateGlbStructure(badMode).errors.join("; "), /mode must be 4/);

  // A dangling node reference is reported.
  const badNode = repackGlb(built.glb, (json) => {
    json.nodes[0].children = [42];
  });
  assert.equal(validateGlbStructure(badNode).ok, false);

  // Truncated file fails at the container level.
  assert.equal(validateGlbStructure(built.glb.subarray(0, built.glb.byteLength - 4)).ok, false);
});

test("bounds check rejects tiny or non-finite extents", () => {
  const flat = defineAsset({
    name: "flat",
    palette: { m: { color: "#ffffff" } },
    build: () => [part("p", box({ size: [1, 1, 1] }), "m", { scale: [1, 1e-7, 1] })],
  });
  const asset = compileAsset(flat);
  const results = runChecks(asset, buildGlb(asset).glb);
  assert.equal(results.find((c) => c.id === "bounds")?.ok, false);
});

test("recipe views compile, validate and export glTF cameras", () => {
  const def = defineAsset({
    name: "view_probe",
    palette: { m: { color: "#ffffff" } },
    views: {
      front: { eye: [0, 1, 3], target: [0, 1, 0] },
      angled: { eye: [2, 2, 2], target: [0, 0.5, 0], fov: 30 },
    },
    build: () => [part("cube", box({ size: [1, 1, 1] }), "m")],
  });
  const asset = compileAsset(def);
  assert.equal(asset.views.length, 2);
  assert.equal(asset.views[0].name, "front");
  assert.equal(asset.views[0].fov, 45);
  assert.equal(asset.views[1].fov, 30);

  const built = buildGlb(asset);
  assert.equal(validateGlbStructure(built.glb).ok, true);
  const doc = readGlb(built.glb).json;
  assert.equal(doc.cameras.length, 2);
  assert.equal(doc.cameras[0].name, "view_front");
  assert.equal(doc.cameras[0].type, "perspective");
  close(doc.cameras[0].perspective.yfov, 45 * DEG, 1e-6);
  assert.equal(doc.cameras[1].perspective.yfov.toFixed(6), (30 * DEG).toFixed(6));
  close(doc.cameras[0].perspective.znear, 0.05);
  assert.equal(doc.scenes[0].nodes.length, 3);
  assert.equal(doc.scenes[0].nodes[0], 0);
  const front = doc.nodes[doc.scenes[0].nodes[1]];
  assert.equal(front.name, "view_front");
  assert.equal(front.camera, 0);
  assert.deepEqual(front.translation, [0, 1, 3]);
  // Camera looks down local -Z: rotation maps -Z to the target direction, +Y stays up.
  closeVec(rotateByQuat(front.rotation, [0, 0, -1]), [0, 0, -1], 1e-5);
  closeVec(rotateByQuat(front.rotation, [0, 1, 0]), [0, 1, 0], 1e-5);

  // quatLookAt handles straight-down views and oblique targets.
  const down = quatLookAt([0, 5, 0], [0, 0, 0]);
  close(Math.hypot(down[0], down[1], down[2], down[3]), 1, 1e-6);
  const oblique = quatLookAt([2, 2, 2], [0, 0.5, 0]);
  const expected = normalize([-2, -1.5, -2]);
  closeVec(rotateByQuat(oblique, [0, 0, -1]), expected, 1e-5);
  const upOblique = rotateByQuat(oblique, [0, 1, 0]);
  close(dot(upOblique, expected), 0, 1e-5);
  assert.ok(upOblique[1] > 0.5);

  // Bad presets fail early with clear messages.
  const base = {
    name: "bad",
    palette: { m: { color: "#ffffff" } },
    build: () => [part("p", box({ size: [1, 1, 1] }), "m")],
  };
  assert.throws(
    () => compileAsset(defineAsset({ ...base, views: { same: { eye: [1, 1, 1], target: [1, 1, 1] } } })),
    /eye and target must differ/,
  );
  assert.throws(
    () => compileAsset(defineAsset({ ...base, views: { wide: { eye: [1, 0, 0], target: [0, 0, 0], fov: 180 } } })),
    /fov/,
  );
  assert.throws(
    () => compileAsset(defineAsset({ ...base, views: { nan: { eye: [NaN, 0, 0], target: [0, 0, 0] } } })),
    /finite/,
  );
  assert.throws(() => compileAsset(defineAsset({ ...base, views: [] as any })), /must be an object/);
});

// ===== render =====
function pngChunks(bytes: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Array<{ type: string; data: Uint8Array }> = [];
  let offset = 8;
  while (offset < bytes.byteLength) {
    const len = view.getUint32(offset, false);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    out.push({ type, data: bytes.subarray(offset + 8, offset + 8 + len) });
    offset += 12 + len;
  }
  return out;
}

/** Minimal decoder for the PNG variant encodePng emits (RGBA8, filter 0 = None). */
export function decodeEncodedPng(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.deepEqual([...bytes.subarray(0, 8)], sig);
  const chunks = pngChunks(bytes);
  assert.deepEqual(chunks.map((c) => c.type), ["IHDR", "IDAT", "IEND"]);
  const ihdr = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset, chunks[0].data.byteLength);
  const width = ihdr.getUint32(0, false);
  const height = ihdr.getUint32(4, false);
  assert.equal(ihdr.getUint8(8), 8);
  assert.equal(ihdr.getUint8(9), 6);
  const raw = new Uint8Array(inflateSync(chunks[1].data));
  const stride = width * 4;
  assert.equal(raw.length, (stride + 1) * height);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 0, "encoder uses filter 0 (None)");
    rgba.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { width, height, rgba };
}

test("encodePng round-trips pixels through zlib and standard PNG chunks", () => {
  const w = 5, h = 3;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = (i * 37) & 0xff;
    rgba[i * 4 + 1] = (i * 91 + 7) & 0xff;
    rgba[i * 4 + 2] = 255 - ((i * 13) & 0xff);
    rgba[i * 4 + 3] = 255;
  }
  const png = encodePng(w, h, rgba, 6);
  const decoded = decodeEncodedPng(png);
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  assert.deepEqual([...decoded.rgba], [...rgba]);

  // Uniform images compress far smaller than the raw pixels.
  const solid = new Uint8Array(64 * 64 * 4).fill(200);
  const pngSolid = encodePng(64, 64, solid);
  assert.ok(pngSolid.byteLength < 400, `solid PNG should be small, got ${pngSolid.byteLength}`);
  assert.throws(() => encodePng(0, 2, new Uint8Array(0)), /positive integers/);
  assert.throws(() => encodePng(2, 2, new Uint8Array(4)), /expected 16 RGBA bytes/);
});

function boxAsset() {
  return compileAsset(
    defineAsset({
      name: "boxy",
      palette: { wood: { color: "#8a5a32" } },
      build: () =>
        group("g", [
          part("base", box({ size: [2, 1, 2] }), "wood", { pos: [0, 0.5, 0] }),
          part("top", box({ size: [1, 1, 1] }), "wood", { pos: [0, 1.5, 0] }),
        ]),
    }),
  );
}

test("renderHero produces a deterministic, opaque, non-empty image", () => {
  const asset = boxAsset();
  const a = renderHero(asset, { size: 128, ssaa: 1 });
  const b = renderHero(asset, { size: 128, ssaa: 1 });
  assert.equal(a.width, 128);
  assert.equal(a.height, 128);
  assert.equal(a.rgba.byteLength, 128 * 128 * 4);
  assert.deepEqual([...a.rgba], [...b.rgba], "renderer is deterministic");

  let nonBackground = 0;
  let warm = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    assert.equal(a.rgba[i + 3], 255);
    // Corner pixels are backdrop (dark navy).
    if (a.rgba[i] > 60) nonBackground++;
    if (a.rgba[i] > a.rgba[i + 2] + 25) warm++;
  }
  assert.ok(nonBackground > 500, `expected a visible subject, got ${nonBackground} bright pixels`);
  assert.ok(warm > 200, `wood material should read warm, got ${warm} warm pixels`);
  // Top-left corner is backdrop, not geometry.
  assert.ok(a.rgba[2] < 80, "corner stays background");
});

test("renderView respects unusual camera angles and supersampling", () => {
  const asset = boxAsset();
  for (const [az, el] of [[0, 8], [90, 10], [180, 20], [270, -15], [0, 89]] as const) {
    const img = renderView(asset, { width: 96, height: 64, azimuth: az, elevation: el, ssaa: 1 });
    assert.equal(img.width, 96);
    assert.equal(img.height, 64);
    let lit = 0;
    for (let i = 0; i < img.rgba.length; i += 4) {
      if (img.rgba[i] > 55 || img.rgba[i + 1] > 55) lit++;
    }
    assert.ok(lit > 40, `subject visible at az=${az} el=${el}`);
  }
  const hi = renderHero(asset, { size: 64, ssaa: 2 });
  assert.equal(hi.rgba.byteLength, 64 * 64 * 4);
});

test("renderTurnaroundSheet has six labelled tiles at the expected size", () => {
  const asset = boxAsset();
  const sheet = renderTurnaroundSheet(asset, { tileWidth: 200, tileHeight: 150, ssaa: 1, glbBytes: 12_345 });
  const expectedW = 24 * 2 + 3 * 200 + 2 * 16;
  const expectedH = 84 + 2 * 150 + 16 + 44;
  assert.equal(sheet.width, expectedW);
  assert.equal(sheet.height, expectedH);
  assert.equal(sheet.rgba.byteLength, expectedW * expectedH * 4);

  // Every tile contains rendered pixels (not blank tiles or clipped subjects).
  const tiles: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const col = i % 3, row = Math.floor(i / 3);
    tiles.push([24 + col * (200 + 16), 84 + row * (150 + 16)]);
  }
  for (const [x0, y0] of tiles) {
    let bright = 0;
    for (let y = y0 + 10; y < y0 + 150 - 40; y++) {
      for (let x = x0 + 10; x < x0 + 190; x++) {
        const o = (y * expectedW + x) * 4;
        if (sheet.rgba[o] > 60) bright++;
      }
    }
    assert.ok(bright > 150, `tile at ${x0},${y0} should contain a visible subject (got ${bright})`);
  }
  // Opaque output, and sheet generation is deterministic.
  for (let i = 3; i < sheet.rgba.length; i += 4) assert.equal(sheet.rgba[i], 255);
  const again = renderTurnaroundSheet(asset, { tileWidth: 200, tileHeight: 150, ssaa: 1, glbBytes: 12_345 });
  assert.deepEqual([...sheet.rgba], [...again.rgba]);
});

test("views sheet composes four labelled tiles and fixed cameras frame eye/target", () => {
  assert.equal(VIEW_ANGLES.length, 4);
  assert.equal(viewsTileSize(2048), 1024);
  assert.equal(viewsTileSize(1024), 512);
  assert.equal(viewsTotalSize({}), 2048);
  assert.equal(viewsTotalSize({ fast: true }), 1024);
  assert.equal(viewsTotalSize({ viewsSize: 1536 }), 1536);
  assert.equal(viewsTotalSize({ viewsSize: 100 }), 512);
  assert.equal(viewsTotalSize({ viewsSize: Number.NaN }), 2048);
  assert.ok(VIEW_MODES.includes("wireframe") && VIEW_MODES.includes("clay"));

  const asset = boxAsset();
  const prepared = prepareScene(asset);
  const tileSize = 96;
  const tiles = VIEW_ANGLES.map((_, i) => renderViewsTile(prepared, i, tileSize, 1, 30, false));
  const sheet = composeViewsSheet(tiles);
  assert.equal(sheet.width, tileSize * 2);
  assert.equal(sheet.height, tileSize * 2);
  assert.equal(sheet.rgba.byteLength, 192 * 192 * 4);
  for (let i = 0; i < 4; i++) {
    const x0 = (i % 2) * tileSize;
    const y0 = Math.floor(i / 2) * tileSize;
    let warm = 0;
    let opaque = 0;
    for (let y = y0; y < y0 + tileSize; y++) {
      for (let x = x0; x < x0 + tileSize; x++) {
        const o = (y * sheet.width + x) * 4;
        if (sheet.rgba[o] > sheet.rgba[o + 2] + 20 && sheet.rgba[o] > 40) warm++;
        if (sheet.rgba[o + 3] === 255) opaque++;
      }
    }
    assert.ok(warm > 150, `views tile ${i} should show the warm wood subject (got ${warm})`);
    assert.equal(opaque, tileSize * tileSize, "views sheet is opaque");
  }

  // Fixed eye/target camera (used by recipe presets) frames the subject without auto-fit.
  const opts = { width: 96, height: 96, fov: 30, ssaa: 1, ground: false, ssao: false } as const;
  const front = renderViewPrepared(prepared, { ...opts, eye: [0, 1.3, 2.6], target: [0, 0.5, 0] });
  const above = renderViewPrepared(prepared, { ...opts, eye: [0, 4.6, 0.05], target: [0, 0.5, 0] });
  const warmPixels = (img: { rgba: Uint8Array }): number => {
    let n = 0;
    for (let i = 0; i < img.rgba.length; i += 4) {
      if (img.rgba[i] > img.rgba[i + 2] + 20 && img.rgba[i] > 40) n++;
    }
    return n;
  };
  assert.ok(warmPixels(front) > 200, "fixed camera in front sees the subject");
  assert.ok(warmPixels(above) > 50, "fixed top-down camera sees the subject");
  assert.notDeepEqual([...front.rgba], [...above.rgba], "eye/target presets change the view");
});

// ===== recipe =====
test("proof recipe sloop_hull compiles deterministically and passes every check", async () => {
  const recipePath = fileURLToPath(new URL("../recipes/sloop_hull.ts", import.meta.url));
  const { spec } = await loadRecipe(recipePath);

  const first = compileAsset(spec);
  const second = compileAsset(spec);
  assert.equal(first.name, "sloop_hull");
  assert.ok(first.stats.parts >= 60, `expected a multi-part ship, got ${first.stats.parts} parts`);
  assert.ok(first.stats.triangles >= 5000, `expected detailed geometry, got ${first.stats.triangles} triangles`);
  assert.ok(first.stats.materials >= 8, `expected a full palette, got ${first.stats.materials} materials`);

  const names = new Set(first.parts.map((p) => p.name));
  for (const expected of ["hull_body", "deck_planking", "bowsprit", "mast", "anchor_stock", "wheel_rim"]) {
    assert.ok(names.has(expected), `recipe is missing expected part "${expected}"`);
  }

  // Two independent compiles + GLB builds are byte-identical (seed-free deterministic build).
  const glbA = buildGlb(first).glb;
  const glbB = buildGlb(second).glb;
  assert.equal(glbA.byteLength, glbB.byteLength);
  assert.deepEqual(Buffer.from(glbA), Buffer.from(glbB));

  // All checks pass against the recipe's own budget.
  const checks = runChecks(first, glbA);
  for (const c of checks) assert.equal(c.ok, true, `${c.id}: ${c.detail}`);
  assert.ok(checks.some((c) => c.id === "glb-structure"));
});
