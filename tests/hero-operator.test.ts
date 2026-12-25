// Phase 5 gate: hero operator recipe — rigged + skinned posed hero with baked
// helmet maps, LOD chain, collision proxies and idle/aim/walk clips.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compileAsset, buildGlb, buildGltfDocument, validateGlbStructure, rigSummary, textureSummary,
  prepareScene, renderViewPrepared, loadRecipe,
} from "../src/index.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RECIPE = path.join(ROOT, "examples", "hero_operator.ts");

test("hero_operator recipe compiles the full Phase 5 pipeline", async () => {
  const { spec } = await loadRecipe(RECIPE);
  assert.equal(spec.name, "hero_operator");
  assert.ok(spec.rig && spec.rig.bones.length === 18, "18-bone humanoid rig");
  assert.equal(spec.animations!.length, 3);
  assert.deepEqual(spec.animations!.map((a) => a.name), ["idle", "aim", "walk"]);
  const bakedMat = spec.palette.helmet as { baked?: { size: number; albedo: unknown; normal: unknown; orm: unknown } };
  assert.ok(bakedMat.baked && bakedMat.baked.size === 512, "helmet uses baked maps");
  assert.ok(bakedMat.baked.albedo instanceof Uint8Array && bakedMat.baked.normal instanceof Uint8Array && bakedMat.baked.orm instanceof Uint8Array);

  const compiled = compileAsset(spec);
  const summary = rigSummary(compiled)!;
  assert.equal(summary.bones, 18);
  assert.ok(summary.skinnedParts >= 60, `hero parts are skinned (${summary.skinnedParts})`);
  assert.ok(summary.maxInfluences <= 4 && summary.weightSumErrors === 0);
  assert.equal(compiled.animations!.length, 3);
  for (const anim of compiled.animations!) {
    assert.ok(anim.tracks.length >= 7 && anim.tracks.length <= 12);
    for (const tr of anim.tracks) assert.ok(tr.bone >= 0 && tr.bone < 18);
  }

  const partNames = compiled.parts.map((p) => p.name);
  assert.ok(partNames.includes("helmet_shell"), "baked helmet shell present");
  assert.ok(partNames.includes("body_lod1") && partNames.includes("body_lod2"), "LOD parts exported");
  assert.ok(partNames.includes("col_body") && partNames.includes("col_torso") && partNames.includes("col_head"), "collision proxies exported");
  const lodOrCol = partNames.filter((n) => /_lod\d+$/.test(n) || /^col_/.test(n));
  assert.ok(lodOrCol.length >= 7);

  const tex = textureSummary(compiled);
  const baked = tex.images.filter((im) => im.kind === "baked");
  assert.equal(baked.length, 3, "albedo + normal + ORM baked PNGs");
  assert.ok(baked.every((im) => im.size === 512 && im.bytes > 1000));

  // Preview skips LOD + collision parts; GLB keeps them.
  const scene = prepareScene(compiled);
  assert.equal(scene.parts.length, compiled.parts.length - lodOrCol.length);
  assert.ok(scene.parts.every((p) => !/_lod\d+$/.test(p.name) && !/^col_/.test(p.name)));

  const glb = buildGlb(compiled);
  assert.equal(validateGlbStructure(glb.glb).ok, true);
  const { doc } = buildGltfDocument(compiled);
  assert.equal(doc.animations!.length, 3);
  assert.equal(doc.skins!.length, 1);
  assert.equal(doc.skins![0].joints.length, 18);
  const nodeNames = doc.nodes.map((n) => n.name);
  for (const anim of doc.animations!) {
    for (const ch of anim.channels) assert.ok(typeof nodeNames[ch.target.node] === "string" && nodeNames[ch.target.node].length > 0);
  }
  const bakedImages = (doc.images ?? []).filter((im) => im.name?.startsWith("baked_"));
  assert.equal(bakedImages.length, 3);
  assert.ok(bakedImages.every((im) => im.name!.startsWith("baked_helmet_")));
  // A skinned primitive uses JOINTS_0/WEIGHTS_0.
  const skinned = doc.meshes!.find((m) => m.name === "helmet_shell")!;
  assert.ok("JOINTS_0" in skinned.primitives[0].attributes && "WEIGHTS_0" in skinned.primitives[0].attributes);

  // Quick beauty render: skinned baked-helmet hero produces a lit silhouette.
  const img = renderViewPrepared(scene, { width: 140, height: 140, ssaa: 1, mode: "beauty", view: { eye: [1.55, 1.18, 3.5], target: [0.0, 0.9, 0.02], fov: 32 } });
  let lit = 0;
  for (let i = 0; i < img.rgba.length; i += 4) if (img.rgba[i] + img.rgba[i + 1] + img.rgba[i + 2] > 120) lit++;
  assert.ok(lit > 800, `hero renders lit pixels (${lit})`);
  assert.ok(fs.statSync(RECIPE).size > 1000);
});
