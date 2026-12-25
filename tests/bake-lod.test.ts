// Phase 3 gate: auto-unwrap atlas, BVH high→low bake (albedo/normal/ORM),
// baked material export/preview, LOD chains and collision proxies.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sphere, decimateGeometry, unwrapAtlas, bakeMaps, bakedPng, lodChain, convexHull, collisionProxy,
  defineAsset, part, group, compileAsset, buildGlb, validateGlbStructure, prepareScene,
  renderViewPrepared, materialPreset, encodeRgbaPng, pngInfo, triangleCount, textureSummary,
  parseGltfDocument, buildGltfDocument, objSidecarTextures, exportMtl,
  type Geometry, type Vec3,
} from "../src/index.ts";

function bounds(g: Geometry) {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (g.positions[i + k] < min[k]) min[k] = g.positions[i + k];
      if (g.positions[i + k] > max[k]) max[k] = g.positions[i + k];
    }
  }
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] as Vec3 };
}

test("unwrapAtlas packs six box-projection charts into non-overlapping 0..1 UVs with tangents", () => {
  const src = sphere({ radius: 0.12, widthSegments: 24, heightSegments: 16 });
  const atlas = unwrapAtlas(src, { size: 256, padding: 3 });
  assert.equal(atlas.atlasSize, 256);
  assert.ok(atlas.charts.length >= 4 && atlas.charts.length <= 6);
  assert.ok(atlas.occupancy > 0.2 && atlas.occupancy <= 1);
  assert.ok(atlas.texelDensity > 10);
  const g = atlas.geometry;
  assert.ok(g.uv && g.uv.length === (g.positions.length / 3) * 2);
  assert.ok(g.tangents && g.tangents.length === (g.positions.length / 3) * 4);
  for (let i = 0; i < g.uv!.length; i++) assert.ok(g.uv![i] >= 0 && g.uv![i] <= 1);
  // Packed chart rectangles never overlap each other.
  for (let a = 0; a < atlas.charts.length; a++) {
    for (let b = a + 1; b < atlas.charts.length; b++) {
      const A = atlas.charts[a], B = atlas.charts[b];
      const overlap = A.x < B.x + B.width && B.x < A.x + A.width && A.y < B.y + B.height && B.y < A.y + A.height;
      assert.equal(overlap, false, `charts ${a} and ${b} overlap`);
    }
  }
  // Seam vertices are duplicated across charts; triangle count is preserved.
  assert.ok(triangleCount(g) <= triangleCount(src));
  assert.ok(g.positions.length / 3 >= src.positions.length / 3);
  assert.deepEqual(unwrapAtlas(src, { size: 256, padding: 3 }).geometry.positions, g.positions, "deterministic");
  assert.throws(() => unwrapAtlas(src, { size: 100 }), /power of two/);
  assert.throws(() => unwrapAtlas(src, { padding: 100 }), /padding/);
  const empty: Geometry = { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0) };
  assert.throws(() => unwrapAtlas(empty), /no triangles/);
});

test("bakeMaps bakes albedo, tangent normal and ORM from a high sphere onto an unwrapped low mesh", () => {
  const high = sphere({ radius: 0.12, widthSegments: 48, heightSegments: 32 });
  const lowRaw = decimateGeometry(high, { ratio: 0.22 });
  const low = unwrapAtlas(lowRaw, { size: 256, padding: 2 }).geometry;
  const bake = bakeMaps(low, high, { size: 256, padding: 2, aoSamples: 4, color: "#9a8f82", pattern: "skin", roughness: 0.6 });
  assert.equal(bake.size, 256);
  assert.equal(bake.albedo.length, 256 * 256 * 4);
  assert.equal(bake.normal.length, 256 * 256 * 4);
  assert.equal(bake.orm.length, 256 * 256 * 4);
  assert.ok(bake.coverage > 0.2 && bake.coverage < 0.6);
  assert.ok(bake.hitRate > 0.98, `cage rays hit high mesh (${bake.hitRate})`);
  // Normal texels: blue dominant, roughly half the covered normals tilted (LOD silhouette difference).
  let filled = 0, tilted = 0, ormAo = 0;
  for (let i = 0; i < 256 * 256; i++) {
    const o = i * 4;
    if (bake.normal[o + 2] !== 255 || bake.normal[o] !== 128 || bake.normal[o + 1] !== 128) {
      filled++;
      assert.ok(bake.normal[o + 2] > 120, "normal z stays positive");
      if (Math.abs(bake.normal[o] - 128) > 2 || Math.abs(bake.normal[o + 1] - 128) > 2) tilted++;
    }
    ormAo += bake.orm[o];
  }
  assert.ok(filled > 256 * 256 * 0.25, "map dilated and filled");
  assert.ok(tilted > 50, `tangent normals carry relief (${tilted})`);
  assert.ok(ormAo / (256 * 256) > 230, "open sphere gets high AO");
  const png = bakedPng(bake, "albedo")!;
  const info = pngInfo(png);
  assert.deepEqual(info, { width: 256, height: 256, valid: true });
  assert.deepEqual(png, encodeRgbaPng(256, 256, bake.albedo), "PNG encoder deterministic");
  assert.equal(bakedPng(bake, "normal")!.length > 100, true);
  // Determinism.
  assert.deepEqual(bakeMaps(low, high, { size: 256, padding: 2, aoSamples: 4, color: "#9a8f82", pattern: "skin", roughness: 0.6 }).albedo, bake.albedo);
  // Validation.
  assert.throws(() => bakeMaps(low, high, { size: 128 as any }), /size/);
  const noUv = { positions: high.positions, normals: high.normals, indices: high.indices };
  assert.throws(() => bakeMaps(noUv, high, { size: 256 }), /UVs/);
  assert.throws(() => bakeMaps(low, high, { aoSamples: 100 }), /aoSamples/);
});

test("baked materials embed PNG maps in GLB, OBJ sidecars and preview renders", () => {
  const high = sphere({ radius: 0.12, widthSegments: 40, heightSegments: 28 });
  const low = unwrapAtlas(decimateGeometry(high, { ratio: 0.25 }), { size: 256 }).geometry;
  const bake = bakeMaps(low, high, { size: 256, aoSamples: 4, color: "#c27a4e", pattern: "fabric" });
  const asset = defineAsset({
    name: "bake_demo",
    palette: { baked: { color: "#ffffff", baked: bake } },
    build: () => group("root", [part("low", low, "baked")]),
  });
  const compiled = compileAsset(asset);
  assert.equal(compiled.materials[0].baked.size, 256);
  assert.equal(compiled.materials[0].baked.albedo, bake.albedo);
  const glb = buildGlb(compiled);
  assert.equal(validateGlbStructure(glb.glb).ok, true);
  const gltf = buildGltfDocument(compiled);
  const parsed = parseGltfDocument(gltf.doc, gltf.bin, "gltf");
  assert.ok(Array.isArray(parsed.primitives) && parsed.primitives.length === 1, "gltf document parses back");
  assert.equal(glb.json.images?.length, 3, "three baked PNG images embedded");
  assert.ok(glb.json.images!.every((im) => im.name!.startsWith("baked_baked_") && im.mimeType === "image/png"));
  const mat = glb.json.materials[0] as any;
  assert.ok(mat.pbrMetallicRoughness.baseColorTexture, "baked albedo wired");
  assert.deepEqual(mat.pbrMetallicRoughness.baseColorFactor, [1, 1, 1, 1]);
  assert.equal(mat.pbrMetallicRoughness.metallicFactor, 1, "ORM drives metal/rough");
  assert.ok(mat.normalTexture && mat.occlusionTexture, "normal + occlusion wired");
  // Tangents included because a baked normal map exists.
  const attrs = glb.json.meshes![0].primitives[0].attributes;
  assert.ok("TANGENT" in attrs);
  // Summary/OBJ sidecars.
  const sum = textureSummary(compiled);
  assert.equal(sum.count, 3);
  assert.ok(sum.images.every((im) => im.kind === "baked" && im.size === 256 && im.bytes > 100));
  const side = objSidecarTextures(compiled);
  assert.equal(side.length, 3);
  assert.ok(side.every((f) => pngInfo(f.bytes).valid));
  const mtl = exportMtl(compiled);
  assert.ok(mtl.includes("map_Kd bake_demo_baked_albedo.png") || /map_Kd .*albedo\.png/.test(mtl));
  // Preview: baked albedo produces the warm colour, clay does not.
  const scene = prepareScene(compiled);
  const beauty = renderViewPrepared(scene, { width: 160, height: 160, ssaa: 1, azimuth: -30, elevation: 15, mode: "beauty" });
  const warm = (rgba: Uint8Array) => {
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] > rgba[i + 2] + 25) n++;
    return n;
  };
  assert.ok(warm(beauty.rgba) > 600, `baked warm albedo renders (${warm(beauty.rgba)})`);
  assert.ok(sum.bytes > 1000);
  const bad = defineAsset({ name: "bad_bake", palette: { m: { color: "#ffffff", baked: { size: 256, albedo: new Uint8Array(10) } } }, build: () => null });
  assert.throws(() => compileAsset(bad), /RGBA/);
});

test("lodChain decimates progressively and collisionProxy builds hull/box/sphere/capsule solids", () => {
  const src = sphere({ radius: 0.5, widthSegments: 40, heightSegments: 24 });
  const chain = lodChain(src, { ratios: [0.5, 0.25, 0.1] });
  assert.ok(chain.length >= 3);
  assert.equal(chain[0], src);
  const tris = chain.map((g) => triangleCount(g));
  for (let i = 1; i < tris.length; i++) assert.ok(tris[i] < tris[i - 1], `lod ${i} smaller (${tris})`);
  assert.ok(tris[tris.length - 1] >= 64, "minTriangles floor respected");
  const b = bounds(chain[chain.length - 1]);
  assert.ok(Math.abs(b.size[0] - 1) < 0.12 && Math.abs(b.size[1] - 1) < 0.12, "LOD keeps silhouette size");
  assert.throws(() => lodChain(src, { ratios: [1.5] }), /ratios/);
  assert.throws(() => lodChain(src, { ratios: [] }), /ratios/);

  const hull = convexHull(src);
  assert.ok(triangleCount(hull) >= 4 && triangleCount(hull) < triangleCount(src));
  const hb = bounds(hull);
  for (let k = 0; k < 3; k++) {
    assert.ok(hb.min[k] <= -0.47 && hb.max[k] >= 0.47, `hull wraps sphere axis ${k}`);
  }
  assert.ok(hull.uv && hull.tangents, "hull has UVs + tangents");
  assert.throws(() => convexHull([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]]), /collinear/);
  assert.throws(() => convexHull([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]]), /coplanar/);
  assert.throws(() => convexHull([[0, 0, 0], [1, 1, 1]]), /at least 4/);

  const boxProxy = collisionProxy(src, "box");
  assert.equal(triangleCount(boxProxy), 12);
  const sphereProxy = collisionProxy(src, "sphere");
  assert.ok(triangleCount(sphereProxy) > 100);
  const capsuleProxy = collisionProxy(src, "capsule");
  assert.ok(triangleCount(capsuleProxy) > 100);
  for (const p of [boxProxy, sphereProxy, capsuleProxy, collisionProxy(src)]) {
    const pb = bounds(p);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(pb.min[k] + 0.5) < 0.03 && Math.abs(pb.max[k] - 0.5) < 0.03, "proxy encloses bounds");
  }
  assert.throws(() => collisionProxy(src, "cone" as any), /shape/);
});

test("preview skips collision and lod parts while GLB keeps them", () => {
  const sphereG = sphere({ radius: 0.2, widthSegments: 12, heightSegments: 8 });
  const asset = defineAsset({
    name: "lod_group",
    palette: { clay: { color: "#d0c0b0" } },
    build: () => group("root", [
      part("body", sphereG, "clay"),
      group("lods", [part("body_lod1", sphereG, "clay")]),
      group("collision", [part("col_body", sphereG, "clay")]),
    ]),
  });
  const compiled = compileAsset(asset);
  assert.equal(compiled.stats.parts, 3, "all parts exported");
  const scene = prepareScene(compiled);
  assert.equal(scene.parts.length, 1, "only the beauty part is prepared");
  const glb = buildGlb(compiled);
  assert.equal(validateGlbStructure(glb.glb).ok, true);
  const doc = buildGltfDocument(compiled).doc;
  const names = doc.nodes.map((n) => n.name);
  assert.ok(names.includes("body_lod1") && names.includes("col_body"), "lods + collision kept in GLB nodes");
});
