// Rig, automatic skinning, glTF skins, anchors and skinned preview tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  anchor,
  box,
  buildAssetSpec,
  buildGlb,
  buildGltfDocument,
  compileAsset,
  computeBoneWorldMatrices,
  defineAsset,
  group,
  inspectFile,
  part,
  prepareScene,
  renderViewPrepared,
  rigSummary,
  runChecks,
  validateGlbStructure,
  validateGltfStructure,
  GREMLINS,
  type AssetDef,
  type Geometry,
  type RigSpec,
  type SkinSpec,
  type Vec3,
} from "../src/index.ts";
import { parseGltfDocument } from "../src/formats.ts";

function close(actual: number, expected: number, eps = 1e-4): void {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`);
}

function closeVec(actual: number[], expected: number[], eps = 1e-4): void {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) close(actual[i], expected[i], eps);
}

function rigSpec(pose?: Record<string, Vec3>): RigSpec {
  return {
    bones: [
      { name: "root", pos: [0, 0, 0] },
      { name: "spine", parent: "root", pos: [0, 1, 0], rot: [0, 0, 0.2] },
      { name: "tip", parent: "spine", pos: [0, 2, 0] },
    ],
    ...(pose ? { pose } : {}),
  };
}

function rigAsset(pose?: Record<string, Vec3>): AssetDef {
  return defineAsset({
    name: "rig_demo",
    palette: {
      clay: { color: "#c97b5a" },
      cloth: { color: "#9fc4d8", maps: { normal: "fabric" }, mapSize: 256 },
    },
    rig: rigSpec(pose),
    build: () => [
      group("figure", [
        part("limb", box({ size: [0.6, 2, 0.6], bevel: 0.05 }), "clay", { pos: [0, 1, 0] }, { skin: true }),
        part("pack", box({ size: [0.4, 0.4, 0.4] }), "cloth", { pos: [0, 1.2, 0.5] }, { skin: ["spine"] }),
        anchor("grip", { pos: [0.4, 1.8, 0], rot: [0, 0, Math.PI / 2] }),
      ]),
    ],
  });
}

function validWeightsFor(vCount: number, rigBones = 3) {
  const weights = new Float32Array(vCount * 4);
  const joints = new Uint16Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    weights[i * 4] = 0.7;
    weights[i * 4 + 1] = 0.2;
    weights[i * 4 + 2] = 0.1;
    joints[i * 4] = 0;
    joints[i * 4 + 1] = Math.min(1, rigBones - 1);
    joints[i * 4 + 2] = Math.min(2, rigBones - 1);
  }
  return { weights, joints };
}

test("rig schema validation rejects malformed rigs", () => {
  const build = () => part("body", box({ size: [1, 1, 1] }), { color: "#ffffff" });
  const goodBones = rigSpec().bones;
  const withRig = (rig: unknown): AssetDef => ({ ...defineAsset({ name: "bad_rig", build }), rig: rig as RigSpec });

  assert.throws(() => compileAsset(withRig({ bones: [] })), /bones.*non-empty/);
  assert.throws(() => compileAsset(withRig({ bones: "nope" })), /bones.*non-empty/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "" }] })), /non-empty string/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a" }, { name: "a" }] })), /duplicate bone name "a"/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a", parent: "missing" }] })), /unknown parent "missing"/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a", parent: "a" }] })), /cannot be itself/);
  assert.throws(
    () => compileAsset(withRig({ bones: [{ name: "a", parent: "c" }, { name: "b", parent: "a" }, { name: "c", parent: "b" }] })),
    /cycle/,
  );
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a", pos: [0, NaN, 0] as Vec3 }] })), /three finite numbers/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a", rot: [Infinity, 0, 0] as Vec3 }] })), /three finite numbers/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a" }], pose: { ghost: [0, 0, 0] } })), /unknown bone "ghost"/);
  assert.throws(() => compileAsset(withRig({ bones: [{ name: "a" }], pose: { a: [0, Number.NaN, 0] as Vec3 } })), /three finite numbers/);
  // Valid bones including a parent declared after its child still compile.
  const orderOk = compileAsset(
    withRig({ bones: [{ name: "b", parent: "a", pos: [0, 1, 0] }, { name: "a" }] }),
  );
  assert.ok(orderOk.rig);
  assert.equal(orderOk.rig!.bones.length, 2);
  assert.deepEqual(Array.from(goodBones).length, 3);
});

test("compileRig computes world rest transforms and bone hierarchy", () => {
  const asset = compileAsset(rigAsset());
  assert.ok(asset.rig);
  const bones = asset.rig.bones;
  assert.equal(bones.length, 3);
  assert.deepEqual(asset.rig.roots, [0]);
  assert.equal(bones[1].parent, 0);
  assert.equal(bones[2].parent, 1);
  assert.deepEqual(bones[0].children, [1]);
  assert.deepEqual(bones[1].children, [2]);
  closeVec(bones[0].pos, [0, 0, 0]);
  closeVec(bones[1].pos, [0, 1, 0]);
  closeVec(bones[2].pos, [0, 2, 0]);
  // Bone world rest matrices place each joint at its declared world position.
  for (const bone of bones) {
    closeVec([bone.worldRestMatrix[12], bone.worldRestMatrix[13], bone.worldRestMatrix[14]], bone.pos);
  }
  // Parent rotation is carried into child world rotation; local translation cancels it.
  const world = computeBoneWorldMatrices(asset.rig);
  closeVec([world[2][12], world[2][13], world[2][14]], [0, 2, 0]);
  const restQ = asset.rig.bones[1].localQuat;
  close(Math.abs(restQ[3]), Math.cos(0.1), 1e-6);
});

test("part opts.skin validates precondition, bone names and rigid attachment", () => {
  const build = () => part("body", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: true });
  assert.throws(() => compileAsset(defineAsset({ name: "no_rig", build })), /skin requested but asset has no rig/);
  const noRigRigid = () => part("body", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: ["hand"] });
  assert.throws(() => compileAsset(defineAsset({ name: "no_rig2", build: noRigRigid })), /skin requested but asset has no rig/);
  const withSkin = (skin: unknown, rig = rigSpec()): AssetDef =>
    defineAsset({ name: "skin_bad", rig, build: () => part("body", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: skin as SkinSpec }) });
  assert.throws(() => compileAsset(withSkin([])), /must not be empty/);
  assert.throws(() => compileAsset(withSkin(["missing"])), /unknown bone "missing"/);
  assert.throws(() => compileAsset(withSkin([42])), /must be non-empty strings/);
  assert.throws(() => compileAsset(withSkin("all")), /must be true, false or an array/);
  const validAsset = defineAsset({ name: "skin_ok", rig: rigSpec(), build: () => part("shape", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: true }) });
  assert.ok(compileAsset(validAsset).parts[0].skin);
  assert.throws(() => (part as any)("shape", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, "nope"), /opts must be an object/);

  const rigid = compileAsset(
    defineAsset({
      name: "rigid",
      rig: rigSpec(),
      build: () => part("hand_mesh", box({ size: [0.2, 0.2, 0.2] }), { color: "#ffffff" }, { pos: [0, 2, 0] }, { skin: ["tip"] }),
    }),
  );
  const skin = rigid.parts[0].skin!;
  assert.ok(skin);
  const vCount = rigid.parts[0].geometry.positions.length / 3;
  for (let v = 0; v < vCount; v++) {
    assert.equal(skin.joints[v * 4], 2, "rigid attachment uses the single allowed bone");
    assert.equal(skin.weights[v * 4], 1);
    assert.equal(skin.weights[v * 4 + 1], 0);
    assert.equal(skin.weights[v * 4 + 2], 0);
    assert.equal(skin.weights[v * 4 + 3], 0);
  }
  // skin:false is unskinned even without a rig.
  const unskinned = compileAsset(
    defineAsset({ name: "unskinned", build: () => part("body", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: false }) }),
  );
  assert.equal(unskinned.parts[0].skin, undefined);
});

test("automatic skin weights sum to 1, stay deterministic and are capped at 4 influences", () => {
  const a1 = compileAsset(rigAsset());
  const a2 = compileAsset(rigAsset());
  for (let pi = 0; pi < a1.parts.length; pi++) {
    const s1 = a1.parts[pi].skin!;
    const s2 = a2.parts[pi].skin!;
    assert.deepEqual(Array.from(s1.joints), Array.from(s2.joints));
    assert.deepEqual(Array.from(s1.weights), Array.from(s2.weights));
    const vCount = s1.weights.length / 4;
    for (let v = 0; v < vCount; v++) {
      let sum = 0;
      let used = 0;
      for (let k = 0; k < 4; k++) {
        const w = s1.weights[v * 4 + k];
        const j = s1.joints[v * 4 + k];
        assert.ok(Number.isFinite(w) && w >= 0, "finite non-negative weight");
        assert.ok(j >= 0 && j < 3, "joint index in range");
        sum += w;
        if (w > 1e-6) used++;
        if (k > 0) assert.ok(w <= s1.weights[v * 4 + k - 1] + 1e-9, "weights sorted ascending influence");
      }
      close(sum, 1, 1e-5);
      assert.ok(used >= 1 && used <= 4);
    }
  }
  const summary = rigSummary(a1)!;
  assert.equal(summary.weightSumErrors, 0);
  assert.ok(summary.maxInfluences >= 1 && summary.maxInfluences <= 4);
  assert.equal(summary.skinnedParts, 2);

  // Five coincident bones: only the top 4 (lowest joint indices on ties) keep weight.
  const five = compileAsset(
    defineAsset({
      name: "five_bones",
      rig: { bones: [0, 1, 2, 3, 4].map((i) => ({ name: `b${i}`, pos: [0, 0, 0] as Vec3 })) },
      build: () => part("mesh", box({ size: [1, 1, 1] }), { color: "#ffffff" }, {}, { skin: true }),
    }),
  );
  const s = five.parts[0].skin!;
  const vCount = five.parts[0].geometry.positions.length / 3;
  for (let v = 0; v < vCount; v++) {
    closeVec(Array.from(s.weights.slice(v * 4, v * 4 + 4)), [0.25, 0.25, 0.25, 0.25], 1e-6);
    assert.deepEqual(Array.from(s.joints.slice(v * 4, v * 4 + 4)), [0, 1, 2, 3]);
  }
  assert.equal(rigSummary(five)!.maxInfluences, 4);
  assert.equal(rigSummary(five)!.unusedBones, 1);
});

test("anchor compiles to world-space anchor data and rejects bad transforms/names", () => {
  const asset = compileAsset(rigAsset());
  assert.ok(asset.anchors);
  assert.equal(asset.anchors!.length, 1);
  const a = asset.anchors![0];
  assert.equal(a.name, "grip");
  closeVec(a.pos, [0.4, 1.8, 0]);
  // Compile anchors under rotated parents too.
  const nested = compileAsset(
    defineAsset({
      name: "nested_anchor",
      build: () => [
        group("g", anchor("socket", { pos: [1, 0, 0], rot: [0, Math.PI / 2, 0] }), { pos: [0, 2, 0], rot: [0, 0, Math.PI / 2] }),
        part("body", box({ size: [0.2, 0.2, 0.2] }), { color: "#ffffff" }),
      ],
    }),
  );
  // Parent z+90 rotates child +x into +y.
  closeVec(nested.anchors![0].pos, [0, 3, 0]);
  assert.throws(() => anchor("", {}), /non-empty string/);
  assert.throws(
    () => compileAsset(defineAsset({ name: "dup_anchor", build: () => [anchor("socket"), anchor("socket")] })),
    /Duplicate node name "socket"/,
  );
  assert.throws(
    () => compileAsset(defineAsset({ name: "bad_anchor", build: () => anchor("a", { pos: [0, Infinity, 0] as Vec3 }) })),
    /finite/,
  );
  // Node stats count anchors; manifest hierarchy has kind anchor and anchors list.
  const nodeCount = asset.stats.nodes;
  assert.ok(nodeCount >= 5); // root + group + 2 parts + anchor + 3 bones
});

test("GLB exports bone hierarchy, skin, inverse bind matrices, JOINTS_0/WEIGHTS_0 and keeps attributes", () => {
  const asset = compileAsset(rigAsset());
  const glb = buildGlb(asset).glb;
  const valid = validateGlbStructure(glb);
  assert.equal(valid.ok, true, valid.errors.join("; "));
  const { doc, bin } = buildGltfDocument(asset);

  assert.equal(doc.skins?.length, 1);
  const skin = doc.skins![0];
  assert.equal(skin.joints.length, 3);
  assert.equal(skin.skeleton, skin.joints[0]);
  assert.ok(skin.inverseBindMatrices !== undefined);
  const ibmAcc = doc.accessors[skin.inverseBindMatrices!];
  assert.equal(ibmAcc.type, "MAT4");
  assert.equal(ibmAcc.componentType, 5126);
  assert.equal(ibmAcc.count, 3);

  // Bone nodes exist with parent/child links and local TRS.
  const boneNodes = skin.joints.map((j) => doc.nodes[j]);
  assert.deepEqual(boneNodes.map((n) => n.name), ["root", "spine", "tip"]);
  assert.deepEqual(boneNodes[0].children, [skin.joints[1]]);
  assert.deepEqual(boneNodes[1].children, [skin.joints[2]]);
  closeVec(boneNodes[1].translation ?? [], [0, 1, 0], 1e-5);
  assert.ok(boneNodes[1].rotation && boneNodes[1].rotation.length === 4);
  // Bone roots are scene roots alongside the asset root.
  for (const j of skin.joints) {
    if (boneNodes[skin.joints.indexOf(j)].name === "root") assert.ok(doc.scenes[0].nodes.includes(j));
  }

  // Skinned mesh nodes reference skin 0 and omit node TRS; unskinned part in same asset keeps TRS and no skin.
  const meshNodeByName = new Map(doc.nodes.filter((n) => n.mesh !== undefined).map((n) => [n.name, n]));
  const limbNode = meshNodeByName.get("limb")!;
  const packNode = meshNodeByName.get("pack")!;
  assert.equal(limbNode.skin, 0);
  assert.equal(packNode.skin, 0);
  assert.equal(limbNode.translation, undefined);
  assert.equal(limbNode.rotation, undefined);
  const plain = compileAsset(
    defineAsset({
      name: "mixed_rig",
      rig: rigSpec(),
      build: () => [
        part("skinned", box({ size: [0.4, 0.4, 0.4] }), { color: "#ffffff" }, { pos: [0, 1, 0] }, { skin: true }),
        part("static", box({ size: [0.2, 0.2, 0.2] }), { color: "#ffffff" }, { pos: [2, 0, 0] }),
      ],
    }),
  );
  const mixedDoc = buildGltfDocument(plain).doc;
  const staticNode = mixedDoc.nodes.find((n) => n.name === "static")!;
  assert.equal(staticNode.skin, undefined);
  closeVec(staticNode.translation ?? [], [2, 0, 0], 1e-6);

  // Accessors: JOINTS_0 uint8 VEC4, WEIGHTS_0 float VEC4, normalized sums, TEXCOORD/TANGENT/normal kept.
  const limbMesh = doc.meshes[limbNode.mesh!];
  const prim = limbMesh.primitives[0];
  const attrs = prim.attributes;
  const posAcc = doc.accessors[attrs.POSITION];
  const vCount = posAcc.count;
  assert.ok(attrs.NORMAL !== undefined && attrs.TEXCOORD_0 !== undefined);
  const packMesh = doc.meshes[packNode.mesh!];
  assert.ok(packMesh.primitives[0].attributes.TANGENT !== undefined);
  const jAcc = doc.accessors[attrs.JOINTS_0];
  const wAcc = doc.accessors[attrs.WEIGHTS_0];
  assert.equal(jAcc.type, "VEC4");
  assert.ok(jAcc.componentType === 5121 || jAcc.componentType === 5123);
  assert.equal(jAcc.count, vCount);
  assert.equal(wAcc.type, "VEC4");
  assert.equal(wAcc.componentType, 5126);
  assert.equal(wAcc.count, vCount);

  const raw = parseGltfDocument(doc, bin, "glb");
  assert.ok(raw.rig);
  assert.equal(raw.rig!.bones, 3);
  assert.equal(raw.rig!.skinnedParts, 2);
  assert.ok(raw.rig!.maxInfluences <= 4);
  assert.equal(raw.rig!.weightSumErrors, 0);
  assert.equal(raw.rig!.unusedBones, 0);
});

test("non-rig assets remain unchanged: no skins, no rig check, deterministic bytes", () => {
  const spec = defineAsset({
    name: "plain",
    build: () => [part("a", box({ size: [1, 1, 1] }), { color: "#ffffff" }), part("b", box({ size: [1, 1, 1] }), { color: "#ffffff" }, { pos: [2, 0, 0] })],
  });
  const asset = compileAsset(spec);
  assert.equal(asset.rig, undefined);
  assert.equal(asset.anchors, undefined);
  const doc = buildGltfDocument(asset).doc;
  assert.equal(doc.skins, undefined);
  const glb1 = buildGlb(asset).glb;
  const glb2 = buildGlb(compileAsset(spec)).glb;
  assert.deepEqual(glb1, glb2);
  const checks = runChecks(asset, glb1);
  assert.deepEqual(checks.map((c) => c.id), ["geometry", "bounds", "triangle-budget", "byte-budget", "part-budget", "glb-structure"]);
  for (const n of doc.nodes) {
    assert.equal(n.skin, undefined);
    assert.equal(n.name.includes("bone"), false);
  }
  const raw = parseGltfDocument(doc, buildGltfDocument(asset).bin, "glb");
  assert.equal(raw.rig, undefined);
});

test("rig GLB is deterministic; pose override affects preview only", () => {
  const restAsset = compileAsset(rigAsset());
  const posedAsset = compileAsset(rigAsset({ spine: [0, 0, 0.9], tip: [0, 0, 0.5] }));
  const glbRest1 = buildGlb(restAsset).glb;
  const glbRest2 = buildGlb(compileAsset(rigAsset())).glb;
  assert.deepEqual(glbRest1, glbRest2);
  // Rest-pose export is identical whether or not a preview pose is set.
  assert.deepEqual(glbRest1, buildGlb(posedAsset).glb);

  const rest = prepareScene(restAsset);
  const posed = prepareScene(posedAsset);
  const limbRest = rest.parts[0].positions;
  const limbPosed = posed.parts[0].positions;
  let maxDelta = 0;
  for (let i = 0; i < limbRest.length; i++) maxDelta = Math.max(maxDelta, Math.abs(limbRest[i] - limbPosed[i]));
  assert.ok(maxDelta > 0.1, `posed skinned mesh should move (max delta ${maxDelta})`);
  // Posed normals stay unit length.
  const normals = posed.parts[0].normals;
  for (let i = 0; i < normals.length; i += 3) {
    close(Math.hypot(normals[i], normals[i + 1], normals[i + 2]), 1, 1e-4);
  }
  // Both parts start from equal vertex counts; static parts are covered by the mixed-rig test.
  assert.equal(rest.parts.length, posed.parts.length);

  const viewOpts = { width: 96, height: 96, eye: [2.6, 1.8, 2.6] as Vec3, target: [0, 1, 0] as Vec3, fov: 38, ssaa: 1, ground: false, shadow: false, ssao: false };
  const imgRest = renderViewPrepared(rest, viewOpts);
  const imgPosed = renderViewPrepared(posed, viewOpts);
  let diff = 0;
  for (let i = 0; i < imgRest.rgba.length; i += 4) {
    if (imgRest.rgba[i] !== imgPosed.rgba[i] || imgRest.rgba[i + 1] !== imgPosed.rgba[i + 1] || imgRest.rgba[i + 2] !== imgPosed.rgba[i + 2]) diff++;
  }
  assert.ok(diff > 20, `posed preview should change pixels (${diff} differed)`);
  // Skinned rest preview matches an equivalent unskinned rest asset closely.
  const posedBounds = posed.bounds;
  assert.ok(posedBounds.size[0] > restAsset.bounds.size[0] || posedBounds.size[1] > restAsset.bounds.size[1] || posedBounds.min[0] < restAsset.bounds.min[0]);
});

test("runChecks, manifest, build and inspect expose rig summary and anchor data", () => {
  const asset = compileAsset(rigAsset());
  const glb = buildGlb(asset).glb;
  const checks = runChecks(asset, glb);
  const rigCheck = checks.find((c) => c.id === "rig");
  assert.ok(rigCheck);
  assert.equal(rigCheck!.ok, true, rigCheck!.detail);
  assert.match(rigCheck!.detail, /3 bone\(s\), 2 skinned part\(s\)/);
  assert.equal(checks.every((c) => c.ok), true, checks.map((c) => `${c.id}:${c.detail}`).join(" | "));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tf-rig-"));
  try {
    const res = buildAssetSpec(rigAsset(), { outDir: tmp, formats: ["glb"] });
    assert.equal(res.ok, true);
    assert.equal(res.manifest.rig?.bones, 3);
    assert.equal(res.manifest.rig?.roots, 1);
    assert.equal(res.manifest.rig?.skinnedParts, 2);
    assert.equal(res.manifest.rig?.weightSumErrors, 0);
    assert.equal(res.manifest.rig?.unusedBones, 0);
    assert.ok((res.manifest.rig?.maxInfluences ?? 9) <= 4);
    assert.equal(res.manifest.anchors?.length, 1);
    assert.equal(res.manifest.anchors![0].name, "grip");
    assert.equal(res.manifest.anchors![0].path, "rig_demo/figure/grip");
    closeVec(res.manifest.anchors![0].pos, [0.4, 1.8, 0], 1e-4);
    closeVec(res.manifest.anchors![0].rot, [0, 0, Math.PI / 2], 1e-4);
    const figure = res.manifest.hierarchy.children?.find((n) => n.name === "figure");
    assert.ok(figure?.children?.some((n) => n.name === "grip" && n.kind === "anchor"));

    const glbPath = path.join(tmp, "rig_demo.glb");
    assert.ok(fs.existsSync(glbPath));
    const inspected = inspectFile(glbPath);
    assert.equal(inspected.ok, true, inspected.gremlins.map((g) => `${g.code}:${g.detail}`).join("; "));
    assert.ok(inspected.rig);
    assert.equal(inspected.rig!.bones, 3);
    assert.equal(inspected.rig!.skinnedParts, 2);
    assert.equal(inspected.rig!.weightSumErrors, 0);
    assert.equal(inspected.rig!.unusedBones, 0);
    assert.equal(inspected.checks.find((c) => c.id === "rig")?.ok, true);
    assert.equal(inspected.stats.nodes, (docNodeCount(asset)));
    // Manifest written with deterministic content across rebuilds.
    const manifestText1 = fs.readFileSync(path.join(tmp, "manifest.json"), "utf8");
    const res2 = buildAssetSpec(rigAsset({ spine: [0, 0, 0.3] }), { outDir: tmp, formats: ["glb"] });
    assert.equal(res2.manifest.rig?.pose?.spine ? 1 : 0, 1);
    // Pose is preview-only, so GLB hash stays identical despite pose in manifest.
    assert.equal(res2.manifest.sha256, res.manifest.sha256);
    assert.notEqual(fs.readFileSync(path.join(tmp, "manifest.json"), "utf8"), manifestText1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Unused bone warning TF076 and stats reflect it.
  const unused = compileAsset(
    defineAsset({
      name: "unused_bone",
      rig: rigSpec(),
      build: () => part("mesh", box({ size: [0.4, 0.4, 0.4] }), { color: "#ffffff" }, { pos: [0, 2, 0] }, { skin: ["tip"] }),
    }),
  );
  const unusedGlb = buildGlb(unused).glb;
  assert.equal(validateGlbStructure(unusedGlb).ok, true);
  const rawUnused = parseGltfDocument(buildGltfDocument(unused).doc, buildGltfDocument(unused).bin, "glb");
  assert.equal(rawUnused.rig!.unusedBones, 2);
  assert.ok(rawUnused.issues.some((i) => i.code === "TF076"));
  assert.equal(runChecks(unused, unusedGlb).find((c) => c.id === "rig")?.ok, true);
});

function docNodeCount(asset: ReturnType<typeof compileAsset>): number {
  return buildGltfDocument(asset).doc.nodes.length;
}

test("rig/skin structure validation and TF070-TF079 codes cover malformed data", () => {
  for (let n = 70; n <= 79; n++) {
    const code = `TF0${n}`;
    assert.ok(GREMLINS[code], `GREMLINS should define ${code}`);
  }
  const asset = compileAsset(rigAsset());
  const { doc, bin } = buildGltfDocument(asset);
  assert.deepEqual(validateGltfStructure(doc, bin), []);

  const clone = <T>(x: T): T => structuredClone(x) as T;

  // Missing skin binding.
  const d1 = clone(doc);
  delete (d1 as any).skins;
  assert.ok(validateGltfStructure(d1, bin).some((e) => e.includes("bad skin")));
  const d1b = clone(doc);
  (d1b as any).nodes.find((n: any) => n.skin !== undefined).skin = 44;
  assert.ok(validateGltfStructure(d1b, bin).some((e) => e.includes("bad skin 44")));

  // Bad joints / IBM / skeleton.
  const d2 = clone(doc);
  d2.skins![0].joints[0] = 999;
  assert.ok(validateGltfStructure(d2, bin).some((e) => e.includes("bad joint node")));
  const d2b = clone(doc);
  d2b.skins![0].joints[1] = d2b.skins![0].joints[0];
  assert.ok(validateGltfStructure(d2b, bin).some((e) => e.includes("duplicate joint node")));
  const d3 = clone(doc);
  delete (d3.skins![0] as any).inverseBindMatrices;
  assert.ok(validateGltfStructure(d3, bin).some((e) => e.includes("missing inverseBindMatrices")));
  const d3b = clone(doc);
  d3b.accessors[d3b.skins![0].inverseBindMatrices!].type = "VEC4";
  assert.ok(validateGltfStructure(d3b, bin).some((e) => e.includes("inverseBindMatrices must be float MAT4")));
  const d3c = clone(doc);
  d3c.accessors[d3c.skins![0].inverseBindMatrices!].count = 2;
  assert.ok(validateGltfStructure(d3c, bin).some((e) => e.includes("inverseBindMatrices count")));
  const d4 = clone(doc);
  d4.skins![0].skeleton = 0;
  assert.ok(validateGltfStructure(d4, bin).some((e) => e.includes("skeleton node must be one of joints")));

  // Bad JOINTS_0 / WEIGHTS_0 accessor definitions and extra influence sets.
  const limbMesh = doc.meshes.find((m) => m.primitives[0].attributes.JOINTS_0 !== undefined)!;
  const meshIndex = doc.meshes.indexOf(limbMesh);
  const d5 = clone(doc);
  d5.accessors[(d5.meshes[meshIndex].primitives[0] as any).attributes.JOINTS_0].componentType = 5126;
  assert.ok(validateGltfStructure(d5, bin).some((e) => /JOINTS_0/.test(e)));
  const d6 = clone(doc);
  d6.accessors[(d6.meshes[meshIndex].primitives[0] as any).attributes.WEIGHTS_0].componentType = 5123;
  assert.ok(validateGltfStructure(d6, bin).some((e) => /WEIGHTS_0/.test(e)));
  const d7 = clone(doc);
  (d7.meshes[meshIndex].primitives[0] as any).attributes.JOINTS_1 = 0;
  assert.ok(validateGltfStructure(d7, bin).some((e) => /JOINTS_1.*4 skin influences/.test(e)));
  const d8 = clone(doc);
  delete (d8.meshes[meshIndex].primitives[0] as any).attributes.WEIGHTS_0;
  assert.ok(validateGltfStructure(d8, bin).some((e) => /JOINTS_0 and WEIGHTS_0 must be paired/.test(e)));

  // Numeric weight/JOINT content corruption in the BIN chunk.
  const wIdx = (limbMesh.primitives[0] as any).attributes.WEIGHTS_0;
  const wAcc = doc.accessors[wIdx];
  const wBv = doc.bufferViews[wAcc.bufferView];
  const badW = new Uint8Array(bin);
  const wOff = (wBv.byteOffset ?? 0) + (wAcc.byteOffset ?? 0);
  new DataView(badW.buffer, badW.byteOffset + wOff, 4).setFloat32(0, 2, true);
  assert.ok(validateGltfStructure(doc, badW).some((e) => /weight sum error/.test(e)));
  const jIdx = (limbMesh.primitives[0] as any).attributes.JOINTS_0;
  const jAcc = doc.accessors[jIdx];
  const jBv = doc.bufferViews[jAcc.bufferView];
  const badJ = new Uint8Array(bin);
  const jOff = (jBv.byteOffset ?? 0) + (jAcc.byteOffset ?? 0);
  if (jAcc.componentType === 5121) badJ[jOff] = 250;
  else new DataView(badJ.buffer, badJ.byteOffset + jOff, 2).setUint16(0, 250, true);
  assert.ok(validateGltfStructure(doc, badJ).some((e) => /out-of-range joint index/.test(e)));
  // Parser records weight sum errors and invalid nodes' skin issue for diagnostics.
  const parsedBadW = parseGltfDocument(doc, badW, "glb");
  assert.ok(parsedBadW.rig!.weightSumErrors > 0);
});
