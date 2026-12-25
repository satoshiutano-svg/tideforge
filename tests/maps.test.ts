import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { inflateSync } from "node:zlib";
import {
  box, cylinder, cone, sphere, torus, lathe, extrude, loft, tube,
  computeTangents, ensureGeometryUv, uvTransform, uvBox, uvPlanar, uvCylindrical, uvSpherical,
  transformGeometry, mergeGeometries, texturePattern, TAU,
  compileAsset, resolveMaterialSpec, runChecks, validateGlbStructure, buildGlb, readGlb,
  getMapData, getMapPng, pngInfo, MAP_SIZES,
  inspectFile, diagnoseAsset, parseObj, prepareScene, renderViewPrepared,
  type Geometry,
} from "../src/index.ts";
import { evaluateRecipeSource, buildAssetSpec } from "../src/build.ts";

const MAPS_RECIPE = `
import { defineAsset, group, part, box, sphere, cylinder } from "tideforge";
export default defineAsset({
  name: "mapped_crate",
  palette: {
    wood: { color: "#a9784a", roughness: 0.6, maps: { albedo: "wood", normal: "wood", orm: "wood" } },
    iron: { color: "#8d949c", roughness: 0.4, metallic: 0.9, texture: "metal" },
    stone: { color: "#888888", maps: { albedo: "stone", normal: "stone", orm: "stone", normalScale: 1.4 }, mapSize: 256 },
  },
  budget: { triangles: 40000, bytes: 4000000, parts: 40, textureCount: 12, textureBytes: 2000000 },
  build: () => [
    group("rig", [
      part("crate", box({ size: [1, 0.8, 0.8], bevel: 0.03 }), "wood", { pos: [-0.9, 0.4, 0] }),
      part("crate_lid", box({ size: [1, 0.1, 0.8] }), "wood", { pos: [-0.9, 0.85, 0] }),
      part("post", cylinder({ radius: 0.1, height: 1, segments: 12 }), "iron", { pos: [0, 0.5, 0] }),
      part("ball", sphere({ radius: 0.35, widthSegments: 16, heightSegments: 10 }), "stone", { pos: [0.9, 0.4, 0] }),
    ]),
  ],
});
`;

function decodePng(bytes: Uint8Array): { width: number; height: number; pixels: Uint8Array } {
  const buf = Buffer.from(bytes);
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let off = 8;
  let width = 0, height = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[9], 6);
    } else if (type === "IDAT") idat.push(data);
    off += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const pixels = new Uint8Array(width * height * 4);
  assert.equal(raw.length, height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    assert.equal(filter, 0, "expected filter 0 rows");
    pixels.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { width, height, pixels };
}

function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tideforge-maps-${tag}-`));
}

test("all primitives author UVs and compute unit tangents with +/-1 handedness", () => {
  const geoms: Geometry[] = [
    box({ size: [1, 1, 1], bevel: 0.04 }),
    cylinder({ radius: 0.5, height: 1, segments: 16 }),
    cone({ radius: 0.5, height: 1, segments: 16 }),
    sphere({ radius: 0.5, widthSegments: 16, heightSegments: 10 }),
    torus({ radius: 0.7, tube: 0.2, radialSegments: 8, tubularSegments: 16 }),
    lathe({ profile: [[0.1, 0], [0.4, 0.2], [0.3, 0.8], [0.05, 1]], segments: 12 }),
    extrude({ points: [[-0.4, -0.3], [0.4, -0.3], [0.4, 0.3], [-0.4, 0.3]], depth: 0.6 }),
    loft({ sections: [{ z: 0, points: [[-0.4, -0.3], [0.4, -0.3], [0.4, 0.3], [-0.4, 0.3]] }, { z: 0.8, points: [[-0.3, -0.25], [0.3, -0.25], [0.3, 0.25], [-0.3, 0.25]] }] }),
    tube({ points: [[0, 0, 0], [0, 0.4, 0.1], [0, 0.8, 0]], radius: 0.1, radialSegments: 8 }),
  ];
  for (const g of geoms) {
    const vc = g.positions.length / 3;
    assert.ok(g.uv instanceof Float32Array, "primitive must author UVs");
    assert.equal(g.uv!.length, vc * 2);
    for (let i = 0; i < g.uv!.length; i++) assert.ok(Number.isFinite(g.uv![i]), "UV must be finite");
    const tan = computeTangents(g);
    assert.equal(tan.length, vc * 4);
    for (let i = 0; i < vc; i++) {
      const tx = tan[i * 4], ty = tan[i * 4 + 1], tz = tan[i * 4 + 2], w = tan[i * 4 + 3];
      assert.ok(Math.abs(Math.hypot(tx, ty, tz) - 1) < 1e-4, "tangent must be unit length");
      assert.ok(Math.abs(Math.abs(w) - 1) < 1e-6, "tangent w must be +/-1");
      const nx = g.normals[i * 3], ny = g.normals[i * 3 + 1], nz = g.normals[i * 3 + 2];
      assert.ok(Math.abs(tx * nx + ty * ny + tz * nz) < 1e-4, "tangent must be orthogonal to normal");
    }
  }

  // Merge preserves tangents only when every part supplies them; transform preserves UVs.
  const a = box({ size: [1, 1, 1] });
  const b = sphere({ radius: 0.5 });
  const ta = { ...a, tangents: computeTangents(a) };
  const tb = { ...b, tangents: computeTangents(b) };
  assert.ok(mergeGeometries([ta, tb]).tangents);
  assert.equal(mergeGeometries([ta, b]).tangents, undefined);
  const moved = transformGeometry(ta, { pos: [1, 2, 3] });
  assert.ok(moved.uv && moved.uv.length === a.uv!.length);
  assert.equal(moved.tangents, undefined);

  // Fallback box UVs and UV helpers keep geometry counts intact.
  const raw: Geometry = { positions: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) };
  assert.equal(raw.uv, undefined);
  assert.equal(ensureGeometryUv(raw).length, 6);
  const fallback: Geometry = { ...raw, uv: ensureGeometryUv(raw) };
  for (const out of [uvTransform(fallback, { scale: 2, offset: [0.25, 0.5], rotation: Math.PI / 2 }), uvBox(fallback, { scale: 0.5 }), uvPlanar(fallback, { axis: "y", scale: 0.5 }), uvCylindrical(fallback, { axis: "y" }), uvSpherical(fallback)]) {
    assert.equal(out.positions.length, raw.positions.length);
    assert.equal(out.uv!.length, 6);
    assert.ok([...out.uv!].every(Number.isFinite));
  }
  const transformed = uvTransform(fallback, { scale: 2, offset: [1, 2] });
  assert.ok(Math.abs(transformed.uv![0] - fallback.uv![0] * 2 - 1) < 1e-6);
  assert.ok(Math.abs(transformed.uv![1] - fallback.uv![1] * 2 - 2) < 1e-6);
});

test("UV layout scale matches metres and seams do not stretch across the strip", () => {
  const b = box({ size: [2, 3, 4] });
  let boxUvArea = 0;
  const P = b.positions, UV = b.uv!;
  for (let t = 0; t < b.indices.length; t += 3) {
    const ia = b.indices[t], ib = b.indices[t + 1], ic = b.indices[t + 2];
    const det = (UV[ib * 2] - UV[ia * 2]) * (UV[ic * 2 + 1] - UV[ia * 2 + 1]) -
      (UV[ic * 2] - UV[ia * 2]) * (UV[ib * 2 + 1] - UV[ia * 2 + 1]);
    assert.ok(Math.abs(det) > 1e-9, "box UV triangles must have area");
    boxUvArea += Math.abs(det) * 0.5;
  }
  assert.ok(Math.abs(boxUvArea - 52) < 1e-3, `box UV area ${boxUvArea} should equal 2*(2*3+3*4+2*4)=52`);

  // Every tube / loft UV triangle keeps a sane UV-vs-world area ratio (a wrapped
  // seam without duplicate vertices produces one triangle spanning the strip).
  for (const [label, g] of [
    ["tube", tube({ points: [[0, 0, 0], [0, 1, 0]], radius: 0.1, radialSegments: 8 })],
    ["loft", loft({ sections: [{ z: 0, points: [[-0.4, -0.3], [0.4, -0.3], [0.4, 0.3], [-0.4, 0.3]] }, { z: 0.8, points: [[-0.3, -0.25], [0.3, -0.25], [0.3, 0.25], [-0.3, 0.25]] }] })],
  ] as const) {
    const p = g.positions, uv = g.uv!, idx = g.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
      const e1x = p[ib * 3] - p[ia * 3], e1y = p[ib * 3 + 1] - p[ia * 3 + 1], e1z = p[ib * 3 + 2] - p[ia * 3 + 2];
      const e2x = p[ic * 3] - p[ia * 3], e2y = p[ic * 3 + 1] - p[ia * 3 + 1], e2z = p[ic * 3 + 2] - p[ia * 3 + 2];
      const wArea = Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x) * 0.5;
      if (wArea < 1e-9) continue;
      const det = (uv[ib * 2] - uv[ia * 2]) * (uv[ic * 2 + 1] - uv[ia * 2 + 1]) -
        (uv[ic * 2] - uv[ia * 2]) * (uv[ib * 2 + 1] - uv[ia * 2 + 1]);
      const ratio = Math.abs(det) * 0.5 / wArea;
      assert.ok(ratio > 0.3 && ratio < 3, `${label} UV/world triangle area ratio ${ratio.toFixed(2)} out of range`);
    }
  }
});

test("tangents follow glTF convention: B = cross(N, T) * w points toward -v (OpenGL +Y up)", () => {
  const g: Geometry = {
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    // glTF/OpenGL-style top-left UV origin: bottom edge has v=1, top edge v=0.
    uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
  const tan = computeTangents(g);
  for (let i = 0; i < 4; i++) {
    const tx = tan[i * 4], ty = tan[i * 4 + 1], tz = tan[i * 4 + 2], w = tan[i * 4 + 3];
    assert.ok(Math.abs(tx - 1) < 1e-5 && Math.abs(ty) < 1e-5 && Math.abs(tz) < 1e-5);
    assert.equal(w, 1);
    // B = cross(N, T) * w = (0, 1, 0), visual up = -v.
    assert.ok(Math.abs(0 * tz - 1 * ty) < 1e-5);
  }
});

test("procedural map data: deterministic RGBA, normal OpenGL sign, ORM channels", () => {
  assert.deepEqual([...MAP_SIZES], [256, 512, 1024, 2048]);
  const size = 256;
  const albedo = getMapData("wood", "albedo", size);
  assert.equal(albedo.length, size * size * 4);
  for (let i = 0; i < albedo.length; i += 4) {
    assert.equal(albedo[i], albedo[i + 1]);
    assert.equal(albedo[i], albedo[i + 2]);
    assert.equal(albedo[i + 3], 255);
  }
  assert.ok(albedo.some((v, i) => i % 4 === 0 && v < 200), "albedo must carry pattern contrast");

  const normal = getMapData("fabric", "normal", size);
  for (let i = 0; i < size * size; i++) {
    const nx = normal[i * 4] / 127.5 - 1;
    const ny = normal[i * 4 + 1] / 127.5 - 1;
    const nz = normal[i * 4 + 2] / 127.5 - 1;
    assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 0.02, `normal texel ${i} must be unit length`);
    assert.ok(nz > 0);
  }
  // Green must be OpenGL +Y: sign(G - 0.5) matches dh/dv (v increasing down the image);
  // red matches -dh/du.
  let checked = 0;
  for (let y = 8; y < 40 && checked < 12; y += 3) {
    for (let x = 8; x < 40 && checked < 12; x += 3) {
      const h = (px: number, py: number) => texturePattern("fabric", (px + 0.5) / size, (py + 0.5) / size);
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      if (Math.abs(dx) < 0.01 || Math.abs(dy) < 0.01) continue;
      const o = (y * size + x) * 4;
      const nx = normal[o] / 127.5 - 1;
      const ny = normal[o + 1] / 127.5 - 1;
      assert.ok(nx * dx < 0, `red must oppose dh/du at ${x},${y}`);
      assert.ok(ny * dy > 0, `green must follow +Y-up slope at ${x},${y}`);
      checked++;
    }
  }
  assert.ok(checked >= 4, "expected enough sample texels with slope");

  const ormWood = getMapData("wood", "orm", size);
  const ormMetal = getMapData("metal", "orm", size);
  assert.ok(ormMetal.some((v, i) => i % 4 === 2 && v === 255));
  assert.ok(ormWood.every((v, i) => i % 4 !== 2 || v === 0));
  for (let i = 0; i < ormWood.length; i += 4) {
    assert.ok(ormWood[i] >= 0 && ormWood[i] <= 255);
    assert.ok(ormWood[i + 1] > 100 && ormWood[i + 1] < 250);
    assert.equal(ormWood[i + 3], 255);
  }
});

test("deterministic pure-JS PNG encoder round-trips through zlib", () => {
  for (const kind of ["wood", "metal", "brick"] as const) {
    for (const channel of ["albedo", "normal", "orm"] as const) {
      const png = getMapPng(kind, channel, 256);
      assert.equal(pngInfo(png).valid, true);
      assert.equal(pngInfo(png).width, 256);
      assert.equal(pngInfo(png).height, 256);
      assert.deepEqual(Buffer.from(png), Buffer.from(getMapPng(kind, channel, 256)));
      const decoded = decodePng(png);
      assert.deepEqual(decoded.pixels, getMapData(kind, channel, 256));
    }
  }
  assert.equal(pngInfo(new Uint8Array(40)).valid, false);
});

test("material maps validation and compilation defaults", () => {
  const m = resolveMaterialSpec("mat", { color: "#ffffff", maps: { albedo: "wood", normal: "stone" } });
  assert.equal(m.maps.albedo, "wood");
  assert.equal(m.maps.normal, "stone");
  assert.equal(m.maps.orm, null);
  assert.equal(m.maps.normalScale, 1);
  assert.equal(m.mapSize, 256);
  assert.throws(() => resolveMaterialSpec("mat", { color: "#ffffff", maps: { albedo: "nope" as any } }), /texture|maps|kind/i);
  assert.throws(() => resolveMaterialSpec("mat", { color: "#ffffff", maps: { normalScale: -1 } }), /normalScale/i);
  assert.throws(() => resolveMaterialSpec("mat", { color: "#ffffff", mapSize: 300 as any }), /mapSize/i);
});

test("map pipeline exports deduped PBR maps, tangents, manifest/inspect stats and OBJ sidecars", () => {
  const spec = evaluateRecipeSource(MAPS_RECIPE, "maps.ts");
  const asset = compileAsset(spec);
  const built = buildGlb(asset);
  const parsed = readGlb(built.glb);
  const doc: any = parsed.json;
  assert.deepEqual(validateGlbStructure(built.glb).errors, []);
  assert.equal(doc.materials.length, 3);
  // wood (albedo+normal+orm) + stone (albedo+normal+orm) + legacy metal = 7 images/textures.
  assert.equal(doc.images.length, 7);
  assert.equal(doc.textures.length, 7);
  assert.deepEqual(doc.textures.map((t: any) => doc.images[t.source].name).sort(), [
    "procedural_metal",
    "procedural_stone_albedo_256",
    "procedural_stone_normal_256",
    "procedural_stone_orm_256",
    "procedural_wood_albedo_256",
    "procedural_wood_normal_256",
    "procedural_wood_orm_256",
  ]);
  const woodMat = doc.materials.find((m: any) => m.name === "wood");
  assert.ok(woodMat.pbrMetallicRoughness.baseColorTexture);
  assert.ok(woodMat.pbrMetallicRoughness.metallicRoughnessTexture);
  assert.equal(woodMat.occlusionTexture.index, woodMat.pbrMetallicRoughness.metallicRoughnessTexture.index);
  assert.ok(woodMat.normalTexture);
  assert.equal(woodMat.pbrMetallicRoughness.metallicFactor, 1);
  assert.equal(woodMat.pbrMetallicRoughness.roughnessFactor, 1);
  const stoneMat = doc.materials.find((m: any) => m.name === "stone");
  assert.equal(stoneMat.normalTexture.scale, 1.4);
  for (const img of doc.images) {
    const bv = doc.bufferViews[img.bufferView];
    const info = pngInfo(parsed.bin.subarray(bv.byteOffset, bv.byteOffset + bv.byteLength));
    assert.equal(info.valid, true, `${img.name} must be valid PNG`);
    assert.equal(info.width, img.name === "procedural_metal" ? 128 : 256);
  }
  // Every primitive gets UVs; normal-mapped materials get unit TANGENT VEC4.
  for (let mi = 0; mi < doc.meshes.length; mi++) {
    const prim = doc.meshes[mi].primitives[0];
    assert.ok(prim.attributes.TEXCOORD_0 !== undefined);
    const uvAcc = doc.accessors[prim.attributes.TEXCOORD_0];
    assert.equal(uvAcc.type, "VEC2");
    const matName = asset.materials[asset.parts[mi].material].name;
    const hasTan = prim.attributes.TANGENT !== undefined;
    assert.equal(hasTan, matName === "wood" || matName === "stone");
    if (hasTan) {
      const tanAcc = doc.accessors[prim.attributes.TANGENT];
      assert.equal(tanAcc.type, "VEC4");
      assert.equal(tanAcc.componentType, 5126);
    }
  }

  // Checks clean; inspect reports maps, textures and texel density.
  const checks = runChecks(asset, built.glb);
  assert.ok(checks.every((c) => c.ok), JSON.stringify(checks));
  assert.equal(checks.some((c) => c.id === "texture-budget"), true);
  const dir = tempDir("inspect");
  try {
    const glbPath = path.join(dir, "mapped_crate.glb");
    fs.writeFileSync(glbPath, built.glb);
    const inspected = inspectFile(glbPath);
    assert.equal(inspected.ok, true);
    assert.equal(inspected.materials.filter((m) => m.hasNormalMap).length, 2);
    assert.equal(inspected.materials.filter((m) => m.hasOrmMap).length, 2);
    assert.equal(inspected.materials.find((m) => m.name === "wood")?.hasAlbedoMap, true);
    assert.equal(inspected.textures?.length, 7);
    assert.ok((inspected.texelDensity ?? 0) > 0);
    assert.equal(inspected.gremlins.some((g) => g.code === "TF045"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Manifest reports maps/mapSize and embedded texture inventory.
  const out = tempDir("build");
  try {
    const res = buildAssetSpec(spec, { outDir: out, formats: ["glb", "obj"] });
    assert.equal(res.ok, true, JSON.stringify(res.gremlins));
    const manifest = JSON.parse(fs.readFileSync(res.files.manifest, "utf8"));
    const woodManifest = manifest.materials.find((m: any) => m.name === "wood");
    assert.deepEqual(woodManifest.maps, { albedo: "wood", normal: "wood", orm: "wood" });
    assert.equal(woodManifest.mapSize, 256);
    assert.equal(manifest.textures.count, 7);
    assert.ok(manifest.textures.bytes > 50000);
    const objPath = res.files.obj!;
    const objText = fs.readFileSync(objPath, "utf8");
    const mtlText = fs.readFileSync(path.join(out, "mapped_crate.mtl"), "utf8");
    assert.match(objText, /^vt /m);
    assert.match(objText, /^f \d+\/\d+\/\d+ /m);
    assert.match(mtlText, /map_Kd mapped_crate_wood_albedo\.png/);
    assert.match(mtlText, /^norm mapped_crate_wood_normal\.png$/m);
    assert.match(mtlText, /^map_Pr mapped_crate_wood_orm\.png$/m);
    const sidecars = fs.readdirSync(out).filter((f) => f.endsWith(".png"));
    assert.equal(sidecars.length, 7);
    const objScene = parseObj(objText, mtlText);
    assert.ok(objScene.primitives.length >= 4);
    assert.ok(objScene.primitives.every((p) => p.uvs && p.uvs.length === (p.positions.length / 3) * 2));

    // Texture budget failure: check id and gremlin code.
    const tight = evaluateRecipeSource(MAPS_RECIPE.replace("textureCount: 12", "textureCount: 2"), "tight.ts");
    const tightAsset = compileAsset(tight);
    const tightGlb = buildGlb(tightAsset).glb;
    const tightChecks = runChecks(tightAsset, tightGlb);
    const budget = tightChecks.find((c) => c.id === "texture-budget");
    assert.ok(budget && !budget.ok);
    const diag = diagnoseAsset(tightAsset, tightGlb);
    assert.ok(diag.gremlins.some((g) => g.code === "TF048"));
    // Assets without texture budgets keep the original check list.
    const plain = compileAsset(evaluateRecipeSource(`import { defineAsset, part, box } from "tideforge"; export default defineAsset({ name: "plain", palette: { p: { color: "#ffffff" } }, build: () => [part("b", box({ size: [1, 1, 1] }), "p")] });`, "plain.ts"));
    const plainChecks = runChecks(plain, buildGlb(plain).glb);
    assert.equal(plainChecks.some((c) => c.id === "texture-budget"), false);
    assert.deepEqual(plainChecks.map((c) => c.id), ["geometry", "bounds", "triangle-budget", "byte-budget", "part-budget", "glb-structure"]);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test("preview samples authored UV maps: albedo, ORM and normal maps affect output", () => {
  const make = (maps: string) => compileAsset(evaluateRecipeSource(`
    import { defineAsset, part, box } from "tideforge";
    export default defineAsset({
      name: "preview_${maps ? "mapped" : "plain"}",
      palette: { m: { color: "#b09070", roughness: 0.55, metallic: 0.0${maps ? `, maps: { albedo: "wood", normal: "wood", orm: "wood" }` : ""} } },
      build: () => [part("box", box({ size: [1, 0.8, 0.7], bevel: 0.04 }), "m")],
    });
  `, "p.ts"));
  const opts = { width: 96, height: 72, ssaa: 1, ground: false, shadow: false, ssao: false, azimuth: -35, elevation: 22 };
  const mapped = make('"albedo"');
  const plain = make("");
  const beautyMapped = renderViewPrepared(prepareScene(mapped), { ...opts, mode: "beauty" });
  const beautyPlain = renderViewPrepared(prepareScene(plain), { ...opts, mode: "beauty" });
  const albMapped = renderViewPrepared(prepareScene(mapped), { ...opts, mode: "albedo" });
  const albPlain = renderViewPrepared(prepareScene(plain), { ...opts, mode: "albedo" });
  const uv = renderViewPrepared(prepareScene(mapped), { ...opts, mode: "uv" });
  let diffBeauty = 0, diffAlbedo = 0, diffUv = 0;
  for (let i = 0; i < beautyMapped.rgba.length; i += 4) {
    if (Math.abs(beautyMapped.rgba[i] - beautyPlain.rgba[i]) > 2) diffBeauty++;
    if (Math.abs(albMapped.rgba[i] - albPlain.rgba[i]) > 2) diffAlbedo++;
    if (Math.abs(uv.rgba[i] - albPlain.rgba[i]) > 2) diffUv++;
  }
  assert.ok(diffBeauty > 100, `mapped beauty should differ from plain (${diffBeauty} px)`);
  assert.ok(diffAlbedo > 100, `albedo map should modulate albedo (${diffAlbedo} px)`);
  assert.ok(diffUv > 100, `uv checker should draw authored UVs (${diffUv} px)`);
  assert.deepEqual(renderViewPrepared(prepareScene(mapped), { ...opts, mode: "beauty" }).rgba, beautyMapped.rgba);

  // Normal map alone changes beauty pixels (tangent-frame perturbation).
  const normalOnly = compileAsset(evaluateRecipeSource(`
    import { defineAsset, part, box } from "tideforge";
    export default defineAsset({
      name: "normal_only",
      palette: { m: { color: "#b09070", roughness: 0.55, maps: { normal: "stone", orm: "stone" } } },
      build: () => [part("box", box({ size: [1, 0.8, 0.7], bevel: 0.04 }), "m")],
    });
  `, "n.ts"));
  const withNormal = renderViewPrepared(prepareScene(normalOnly), { ...opts, mode: "beauty" });
  const noNormal = compileAsset(evaluateRecipeSource(`
    import { defineAsset, part, box } from "tideforge";
    export default defineAsset({
      name: "no_normal",
      palette: { m: { color: "#b09070", roughness: 0.55, maps: { orm: "stone" } } },
      build: () => [part("box", box({ size: [1, 0.8, 0.7], bevel: 0.04 }), "m")],
    });
  `, "n2.ts"));
  const withoutNormal = renderViewPrepared(prepareScene(noNormal), { ...opts, mode: "beauty" });
  let diffNormal = 0;
  for (let i = 0; i < withNormal.rgba.length; i += 4) {
    if (Math.abs(withNormal.rgba[i] - withoutNormal.rgba[i]) > 2) diffNormal++;
  }
  assert.ok(diffNormal > 50, `normal map should perturb lighting (${diffNormal} px)`);
});
