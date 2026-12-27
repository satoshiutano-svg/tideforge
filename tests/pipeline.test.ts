import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildAssetSpec, evaluateRecipeSource, checkRecipe, loadRecipe,
} from "../src/build.ts";
import { compileAsset } from "../src/core.ts";
import { inspectFile, diagnoseRaw, compareSnapshots, loadSnapshot, type RawScene } from "../src/diagnose.ts";
import { loadRawScene } from "../src/formats.ts";
import { renderAscii, renderDiagnosticSheet, renderViewPrepared, prepareScene, type RenderMode } from "../src/render.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TEX_RECIPE = `
import { defineAsset, group, part, box, cylinder, type Geometry } from "tideforge";
export default defineAsset({
  name: "tex_crate",
  title: "Textured Crate",
  palette: {
    wood: { color: "#8a5a30", roughness: 0.8, texture: "wood" },
    steel: { color: "#8d949c", roughness: 0.3, metallic: 0.9, texture: "metal" },
  },
  build: () => [
    group("rig", [
      part("crate", box({ size: [1, 1, 1], bevel: 0.03 }), "wood", { pos: [0, 0.5, 0] }),
      part("post", cylinder({ radius: 0.12, height: 1.2, segments: 12 }), "steel", { pos: [0, 1.6, 0] }),
    ]),
  ],
});
`;

function tempDir(tag: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `tideforge-${tag}-`));
}

test("recipe loader injects tideforge API and rejects other imports", () => {
  const spec = evaluateRecipeSource(TEX_RECIPE, "tex.ts");
  assert.equal(spec.name, "tex_crate");
  const compiled = compileAsset(spec);
  assert.equal(compiled.parts.length, 2);
  assert.equal(compiled.materials.length, 2);

  const nsSpec = evaluateRecipeSource(`
    import * as tf from "tideforge";
    export default tf.defineAsset({
      name: "ns_asset",
      palette: { p: { color: "#ffffff" } },
      build: () => [tf.part("p", tf.box({ size: [1, 1, 1] }), "p")],
    });
  `);
  assert.equal(nsSpec.name, "ns_asset");

  assert.throws(
    () => evaluateRecipeSource(`import fs from "node:fs";\nexport default defineAsset({ name: "x", build: () => [] });`),
    /self-contained/,
  );
  assert.throws(() => evaluateRecipeSource(`export default 42;`), /defineAsset/);
});

test("build default writes only GLB + manifest; extras are opt-in", () => {
  const spec = evaluateRecipeSource(TEX_RECIPE, "tex.ts");
  const dir = tempDir("minimal");
  try {
    const res = buildAssetSpec(spec, { outDir: dir });
    assert.equal(res.ok, true);
    assert.equal(res.summary.errors, 0);
    assert.ok(res.files.glb);
    assert.ok(fs.existsSync(res.files.glb));
    assert.ok(fs.existsSync(res.files.manifest));
    assert.deepEqual(fs.readdirSync(dir).sort(), ["manifest.json", "tex_crate.glb"]);
    assert.equal(res.manifest.files.hero, undefined);
    assert.equal(res.manifest.files.report, undefined);
    assert.equal(res.manifest.materials.find((m) => m.name === "wood")?.texture, "wood");
    assert.equal(res.gremlins.filter((g) => g.severity === "error").length, 0);

    // Textured export: glTF has image/texture + TEXCOORD_0, inspect sees hasTexture and no TF045.
    const inspected = inspectFile(res.files.glb!);
    assert.equal(inspected.ok, true);
    assert.equal(inspected.gremlins.some((g) => g.code === "TF045"), false);
    assert.equal(inspected.materials.find((m) => m.name === "wood")?.hasTexture, true);
    const raw = loadRawScene(res.files.glb!).raw;
    assert.ok(raw.primitives.every((p) => p.uvs && p.uvs.length === p.positions.length / 3 * 2));
    const doc = (loadRawScene(res.files.glb!) as any).gltf.doc;
    assert.equal(doc.textures.length, 2);
    assert.equal(doc.images.length, 2);
    assert.equal(doc.images[0].mimeType, "image/png");

    // Deterministic bytes within the runtime.
    const dir2 = tempDir("minimal2");
    try {
      const res2 = buildAssetSpec(spec, { outDir: dir2 });
      assert.equal(res2.manifest.sha256, res.manifest.sha256);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("build extras: all formats inspect cleanly, report schema, ascii, diagnostics", () => {
  const spec = evaluateRecipeSource(TEX_RECIPE, "tex.ts");
  const dir = tempDir("extras");
  try {
    const res = buildAssetSpec(spec, {
      outDir: dir,
      formats: ["glb", "gltf", "obj", "stl", "ply"],
      preview: ["diag"],
      sheetTile: [260, 180],
      ssaa: 1,
      report: true,
      ascii: true,
      fast: true,
    });
    assert.equal(res.ok, true);
    for (const key of ["glb", "gltf", "obj", "stl", "ply", "diagnostics", "report"] as const) {
      assert.ok(res.files[key], `missing ${key}`);
      assert.ok(fs.existsSync(res.files[key]!), `not written ${key}`);
    }
    const report = JSON.parse(fs.readFileSync(res.files.report!, "utf8"));
    assert.equal(report.schema, "tideforge.report/1");
    assert.equal(report.asset, "tex_crate");
    assert.ok(Array.isArray(report.gremlins));
    assert.ok(typeof report.timingsMs.total === "number");
    const manifest = JSON.parse(fs.readFileSync(res.files.manifest, "utf8"));
    assert.equal(manifest.files.report, "report.json");
    assert.equal(manifest.files.diagnostics, "diagnostics.png");
    for (const fmt of ["glb", "gltf", "obj", "stl", "ply"] as const) {
      const r = inspectFile(res.files[fmt]!);
      assert.equal(r.ok, true, `${fmt} inspect failed: ${JSON.stringify(r.gremlins)}`);
      assert.ok(r.stats.triangles > 0);
      assert.equal(r.format, fmt);
    }
    assert.ok(res.ascii && res.ascii.split("\n").length > 4);
    const png = fs.readFileSync(res.files.diagnostics!);
    assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("compareSnapshots detects deltas and newly failing checks", () => {
  const spec = evaluateRecipeSource(TEX_RECIPE, "tex.ts");
  const dirA = tempDir("cmpA");
  const dirB = tempDir("cmpB");
  try {
    buildAssetSpec(spec, { outDir: dirA });
    const a = loadSnapshot(dirA);
    assert.equal(a.snapshot.name, "tex_crate");
    assert.equal(compareSnapshots(a.snapshot, a.snapshot, "self").ok, true);

    const manifest = JSON.parse(fs.readFileSync(path.join(dirA, "manifest.json"), "utf8"));
    manifest.bytes += 2048;
    manifest.stats.triangles += 100;
    manifest.checks.push({ id: "geometry", ok: false, detail: "forced failure" });
    fs.writeFileSync(path.join(dirB, "manifest.json"), JSON.stringify(manifest));
    const b = loadSnapshot(path.join(dirB, "manifest.json"));
    const cmp = compareSnapshots(a.snapshot, b.snapshot, dirB);
    assert.equal(cmp.ok, false);
    assert.deepEqual(cmp.checks.newlyFailing, ["geometry"]);
    assert.equal(cmp.delta.bytes[2], 2048);
    assert.equal(cmp.delta.triangles[2], 100);
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test("diagnoseRaw flags bad geometry, non-finite values and textured-without-UV", () => {
  const raw: RawScene = {
    format: "glb",
    primitives: [
      { name: "tri", positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]), material: 0 },
      {
        name: "bad",
        positions: new Float32Array([0, 0, 0, Number.NaN, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
        indices: new Uint32Array([0, 1, 2]),
        material: 0,
      },
    ],
    materials: [{ name: "painted", hasTexture: true }],
    issues: [],
  };
  const diag = diagnoseRaw(raw);
  const codes = new Set(diag.gremlins.map((g) => g.code));
  assert.ok(codes.has("TF045"), "expected missing UVs gremlin");
  assert.ok(codes.has("TF001"), "expected non-finite gremlin");
  assert.ok(codes.has("TF040"), "expected missing normals gremlin");
  for (const g of diag.gremlins) assert.ok(g.fix.length > 0 && g.code.startsWith("TF"));
});

test("render modes, diagnostic sheet and ASCII are deterministic", () => {
  const asset = compileAsset(evaluateRecipeSource(TEX_RECIPE, "tex.ts"));
  const prepared = prepareScene(asset);
  const modes: RenderMode[] = ["beauty", "wireframe", "normals", "albedo", "uv", "clay"];
  const renders = modes.map((mode) =>
    renderViewPrepared(prepared, { width: 96, height: 72, ssaa: 1, ground: false, shadow: false, mode, ssao: false }),
  );
  for (const r of renders) {
    assert.equal(r.rgba.length, 96 * 72 * 4);
    assert.ok(r.rgba.some((v, i) => i % 4 === 3 && v === 255), "expected opaque pixels");
  }
  // Modes must actually differ (beauty vs normals vs albedo).
  assert.notDeepEqual(renders[0].rgba, renders[1].rgba);
  assert.notDeepEqual(renders[0].rgba, renders[2].rgba);
  assert.notDeepEqual(renders[2].rgba, renders[3].rgba);

  const sheet1 = renderDiagnosticSheet(asset, { tileWidth: 220, tileHeight: 150, ssaa: 1 });
  const sheet2 = renderDiagnosticSheet(asset, { tileWidth: 220, tileHeight: 150, ssaa: 1 });
  assert.equal(sheet1.width, sheet2.width);
  assert.equal(sheet1.height, sheet2.height);
  assert.deepEqual(sheet1.rgba, sheet2.rgba);

  const ascii = renderAscii(asset, { width: 36 });
  assert.ok(ascii.length > 20);
  assert.ok(ascii.split("\n").every((line) => line.length <= 36));
  assert.equal(renderAscii(asset, { width: 36 }), ascii);
});

test("embedded texture PNGs match texturePattern + encodePng (run npm run textures:sync on drift)", async () => {
  const { TEXTURE_PNG_BASE64 } = await import("../src/texture-data.ts");
  const { renderTexturePng, TEXTURE_KINDS, TEXTURE_SIZE } = await import("../scripts/sync-textures.mjs");
  for (const kind of TEXTURE_KINDS) {
    const actual = Buffer.from(TEXTURE_PNG_BASE64[kind], "base64");
    const expected = Buffer.from(renderTexturePng(kind));
    assert.equal(actual.equals(expected), true, `texture ${kind}: src/texture-data.ts drifted — run npm run textures:sync`);
    assert.equal(actual.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(actual.readUInt32BE(16), TEXTURE_SIZE);
    assert.equal(actual.readUInt32BE(20), TEXTURE_SIZE);
  }
});

test("showcase recipes load and pass checks", async () => {
  for (const rel of [
    "recipes/m1_abrams.ts",
    "recipes/grand_castle.ts",
    "recipes/cafe_racer.ts",
    "recipes/f22_raptor.ts",
    "recipes/lighthouse.ts",
  ]) {
    const file = path.join(ROOT, rel);
    const loaded = await loadRecipe(file);
    assert.ok(loaded.spec.name.length > 0);
    const res = await checkRecipe(file);
    assert.equal(res.checksOk, true, `${rel} checks failed`);
    assert.equal(res.summary.errors, 0, `${rel} has errors: ${res.gremlins.filter((g) => g.severity === "error").map((g) => g.code).join(",")}`);
  }
});

test("showcase lighthouse stays detailed, budgeted and warning-free", async () => {
  const res = await checkRecipe(path.join(ROOT, "recipes/lighthouse.ts"));
  assert.equal(res.checksOk, true, JSON.stringify(res.checks));
  assert.equal(res.summary.errors, 0);
  assert.equal(res.summary.warnings, 0);
  assert.ok(res.stats.parts >= 40, `expected >=40 parts, got ${res.stats.parts}`);
  assert.ok(res.stats.triangles >= 12000, `expected >=12000 triangles, got ${res.stats.triangles}`);
  assert.ok(res.stats.materials >= 8, `expected >=8 materials, got ${res.stats.materials}`);
});
