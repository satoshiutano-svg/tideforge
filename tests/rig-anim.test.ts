// Phase 4 gate: humanoid rig from landmarks, built-in clips, pose sampling,
// seeded variations and glTF keyframe animation export.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  humanoidLandmarks, humanoidBase, humanoidRig, humanoidClip, sampleClip, applyClipPose,
  seededRandom, humanoidVariation, samplePoseClip,
  defineAsset, part, group, compileAsset, buildGlb, buildGltfDocument, validateGlbStructure,
  prepareScene, renderViewPrepared, rigSummary,
  type HumanoidPose, type Vec3, type AnimationSpec,
} from "../src/index.ts";

const POSE: HumanoidPose = {
  torso: [0.12, 0.18, 0],
  head: [0.02, -0.14, 0.02],
  hipL: [-0.34, 0, -0.08], kneeL: [0.38, 0, 0], ankleL: [-0.04, -0.16, 0],
  hipR: [0.16, 0, 0.12], kneeR: [0.36, 0, 0], ankleR: [-0.26, 0.22, 0],
};

function rigAsset() {
  const lm = humanoidLandmarks({ pose: POSE });
  const rig = humanoidRig(lm);
  return { lm, rig };
}

test("humanoidRig builds an 18-bone hierarchy from posed landmarks", () => {
  const { lm, rig } = rigAsset();
  const names = rig.bones.map((b) => b.name);
  assert.deepEqual(names, [
    "root", "pelvis", "spine", "chest", "neck", "head",
    "upperArmR", "forearmR", "handR", "upperArmL", "forearmL", "handL",
    "thighR", "shinR", "footR", "thighL", "shinL", "footL",
  ]);
  const byName = new Map(rig.bones.map((b) => [b.name, b]));
  assert.equal(byName.get("root")!.parent, undefined);
  assert.equal(byName.get("pelvis")!.parent, "root");
  assert.equal(byName.get("chest")!.parent, "spine");
  assert.equal(byName.get("head")!.parent, "neck");
  assert.equal(byName.get("forearmR")!.parent, "upperArmR");
  assert.equal(byName.get("handL")!.parent, "forearmL");
  assert.equal(byName.get("shinR")!.parent, "thighR");
  assert.equal(byName.get("footL")!.parent, "shinL");
  // Posed rest positions come from the solved landmarks.
  const close = (a: Vec3, b: Vec3) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6);
  close(byName.get("head")!.pos, lm.head);
  close(byName.get("handR")!.pos, lm.wristR);
  close(byName.get("footR")!.pos, lm.ankleR);
  close(byName.get("thighL")!.pos, lm.hipL);
  assert.deepEqual(byName.get("root")!.pos, [0, 0, 0]);
  // Options trim chains.
  const legsOnly = humanoidRig(lm, { root: false, arms: false });
  assert.ok(!legsOnly.bones.some((b) => b.name.startsWith("upperArm")));
  assert.equal(legsOnly.bones.find((b) => b.name === "pelvis")!.parent, undefined);
  assert.equal(legsOnly.bones.length, 11);
  assert.throws(() => humanoidRig({} as any), /landmarks/);
});

test("rig + automatic skin compiles, exports a skin and reports rig summary", () => {
  const { rig } = rigAsset();
  const base = humanoidBase({ resolution: 22, headResolution: 16, handResolution: 12, footResolution: 12, hairResolution: 12, pose: POSE });
  const asset = defineAsset({
    name: "rig_skin_demo",
    palette: { skin: { color: "#9a7b62" } },
    rig,
    build: () => group("root", [part("body", base.body, "skin", {}, { skin: true })]),
  });
  const compiled = compileAsset(asset);
  const summary = rigSummary(compiled)!;
  assert.equal(summary.bones, 18);
  assert.equal(summary.roots, 1);
  assert.equal(summary.skinnedParts, 1);
  assert.ok(summary.maxInfluences >= 1 && summary.maxInfluences <= 4);
  assert.equal(summary.weightSumErrors, 0);
  assert.ok(summary.unusedBones <= 4, `most bones are used (${summary.unusedBones} unused)`);
  const glb = buildGlb(compiled);
  assert.equal(validateGlbStructure(glb.glb).ok, true);
  assert.equal(glb.json.skins?.length, 1);
  assert.equal(glb.json.skins![0].joints.length, 18);
  const attrs = glb.json.meshes![0].primitives[0].attributes as Record<string, number>;
  assert.ok("JOINTS_0" in attrs && "WEIGHTS_0" in attrs);
});

test("humanoidClip produces looping clips; sampleClip interpolates and loops closed", () => {
  for (const [kind, dur, minTracks] of [["idle", 2.4, 5], ["aim", 1.8, 6], ["walk", 1.0, 8]] as const) {
    const clip = humanoidClip(kind);
    assert.equal(clip.name, kind);
    assert.equal(clip.duration, dur);
    assert.equal(clip.loop, true);
    assert.ok(clip.tracks.length >= minTracks);
    for (const tr of clip.tracks) {
      assert.ok(tr.keys.length >= 2);
      for (let i = 1; i < tr.keys.length; i++) assert.ok(tr.keys[i].t > tr.keys[i - 1].t, "keys ascending");
      assert.ok(tr.keys[0].t === 0 && Math.abs(tr.keys[tr.keys.length - 1].t - dur) < 1e-6, "spans full clip");
    }
    // Loop closure: start pose equals end pose for every track.
    const a = sampleClip(clip, 0), b = sampleClip(clip, dur);
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
    for (const bone of Object.keys(a)) {
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[bone][k] - b[bone][k]) < 1e-6, `loop closes ${kind}.${bone}[${k}]`);
    }
    // Mid-clip differs from rest, and resampling is deterministic.
    const mid = sampleClip(clip, dur * 0.37);
    assert.ok(Object.values(mid).some((r) => Math.hypot(r[0], r[1], r[2]) > 1e-3), "motion present");
    assert.deepEqual(sampleClip(clip, dur * 0.37), mid, "deterministic sampling");
    // Samples are wrapped into [0, duration].
    assert.deepEqual(sampleClip(clip, -1), a);
    assert.deepEqual(sampleClip(clip, dur + 5), b);
    // Interpolated value lies between its neighbouring keys.
    const tr = clip.tracks[0];
    const k0 = tr.keys[0].rot!, k1 = tr.keys[1].rot!;
    const s = sampleClip(clip, tr.keys[1].t * 0.5)[tr.bone];
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(k0[k], k1[k]), hi = Math.max(k0[k], k1[k]);
      assert.ok(s[k] >= lo - 1e-6 && s[k] <= hi + 1e-6, "lerp stays between keys");
    }
  }
  assert.throws(() => humanoidClip("dance" as any), /kind/);
  assert.throws(() => humanoidClip("idle", { duration: 0 }), /duration/);
  assert.throws(() => humanoidClip("idle", { amplitude: -1 }), /amplitude/);
  const scaled = humanoidClip("idle", { amplitude: 2 });
  const base = humanoidClip("idle");
  assert.ok(Math.abs(sampleClip(scaled, 0.6).chest[0] - 2 * sampleClip(base, 0.6).chest[0]) < 1e-6, "amplitude scales");
  assert.throws(() => sampleClip({} as any, 0), /AnimationSpec/);
  assert.throws(() => sampleClip(base, NaN), /finite/);
});

test("applyClipPose layers clip deltas on the rig; walk moves the figure", () => {
  const { rig } = rigAsset();
  const idle = humanoidClip("idle");
  const posed = applyClipPose(rig, idle, 0.8);
  assert.ok(Object.keys(posed.pose ?? {}).length >= 5);
  // spine + chest sample deltas both map onto the solver's torso field.
  const sample = sampleClip(idle, 0.8);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(posed.pose!.torso![k] - (sample.spine[k] + sample.chest[k])) < 1e-9);
  assert.deepEqual(posed.pose!.shoulderR, sample.upperArmR);
  assert.equal(rig.pose, undefined, "original rig untouched");
  // A clip actually changes the solved silhouette.
  const base = humanoidLandmarks({ pose: POSE });
  const moved = humanoidLandmarks({ pose: { ...POSE, ...applyClipPose(rig, humanoidClip("aim"), 0.45).pose } });
  assert.ok(Math.hypot(moved.head[0] - base.head[0], moved.head[1] - base.head[1], moved.head[2] - base.head[2]) > 1e-3);
  assert.ok(Math.hypot(moved.wristR[0] - base.wristR[0], moved.wristR[1] - base.wristR[1], moved.wristR[2] - base.wristR[2]) > 5e-3, "aim clip moves the right arm");
  // samplePoseClip only emits solver pose fields and is deterministic.
  const deltas = samplePoseClip(humanoidClip("aim"), 0.45);
  const allowed = new Set(["torso", "head", "handR", "handL", "shoulderR", "shoulderL", "elbowR", "elbowL", "wristR", "wristL", "hipR", "hipL", "kneeR", "kneeL", "ankleR", "ankleL", "root"]);
  for (const key of Object.keys(deltas)) assert.ok(allowed.has(key), `pose field ${key}`);
  assert.deepEqual(samplePoseClip(humanoidClip("aim"), 0.45), deltas);
});

test("animations compile, validate and export as glTF channels targeting rig bone nodes", () => {
  const { rig } = rigAsset();
  const clip = humanoidClip("idle");
  const asset = defineAsset({
    name: "rig_anim_demo",
    palette: { cloth: { color: "#4c5840" } },
    rig,
    animations: [clip, humanoidClip("walk")],
    build: () => group("root", [part("head", humanoidBase({ resolution: 18, headResolution: 12, handResolution: 10, footResolution: 10, hairResolution: 10 }).head, "cloth")]),
  });
  const compiled = compileAsset(asset);
  assert.equal(compiled.animations!.length, 2);
  assert.equal(compiled.animations![0].tracks.length, clip.tracks.length);
  const { doc } = buildGltfDocument(compiled);
  assert.equal(doc.animations!.length, 2);
  const anim = doc.animations![0];
  assert.equal(anim.name, "idle");
  assert.equal(anim.channels.length, anim.samplers.length);
  const nodeNames = doc.nodes.map((n) => n.name);
  let sawTranslation = false;
  for (const ch of anim.channels) {
    const smp = anim.samplers[ch.sampler];
    assert.equal(smp.interpolation, "LINEAR");
    const inAcc = doc.accessors[smp.input], outAcc = doc.accessors[smp.output];
    assert.equal(inAcc.type, "SCALAR");
    assert.equal(inAcc.min!.length, 1);
    assert.equal(inAcc.min![0], 0);
    assert.ok(Math.abs(inAcc.max![0] - clip.duration) < 1e-6 || inAcc.max![0] <= clip.duration + 1e-6);
    assert.ok(nodeNames[ch.target.node].startsWith("") && rig.bones.some((b) => b.name === nodeNames[ch.target.node]));
    if (ch.target.path === "rotation") {
      assert.equal(outAcc.type, "VEC4");
      assert.equal(outAcc.count, inAcc.count);
    } else {
      assert.equal(ch.target.path, "translation");
      assert.equal(outAcc.type, "VEC3");
      sawTranslation = sawTranslation || ch.target.path === "translation";
    }
    assert.ok(ch.target.node >= doc.nodes.length - 30, "targets appended rig bone nodes");
  }
  // Walk clip carries a pelvis translation track.
  const walk = doc.animations![1];
  const trans = walk.channels.filter((c) => c.target.path === "translation");
  assert.equal(trans.length, 1);
  assert.equal(doc.nodes[trans[0].target.node].name, "pelvis");
  void sawTranslation;
  const glb = buildGlb(compiled);
  assert.equal(validateGlbStructure(glb.glb).ok, true);
  assert.equal(glb.json.animations!.length, 2);
  // Deterministic bytes.
  assert.deepEqual(buildGlb(compileAsset(asset)).glb, glb.glb);
  // Preview still renders.
  const scene = prepareScene(compiled);
  const img = renderViewPrepared(scene, { width: 200, height: 200, ssaa: 1, azimuth: -20, elevation: 10, mode: "beauty" });
  let pix = 0;
  for (let i = 3; i < img.rgba.length; i += 4) if (img.rgba[i] > 0) pix++;
  assert.ok(pix > 500, "rigged asset renders");
});

test("animation validation rejects bad clips", () => {
  const { rig } = rigAsset();
  const head = humanoidBase({ resolution: 18, headResolution: 12, handResolution: 10, footResolution: 10, hairResolution: 10 }).head;
  const make = (animations: unknown, withRig = true) => defineAsset({
    name: "bad_anim",
    palette: { m: { color: "#808080" } },
    ...(withRig ? { rig } : {}),
    animations: animations as AnimationSpec[],
    build: () => part("p", head, "m"),
  });
  const track = { bone: "head", keys: [{ t: 0, rot: [0, 0, 0] as Vec3 }, { t: 1, rot: [0.1, 0, 0] as Vec3 }] };
  const ok = { name: "ok", duration: 1, tracks: [track] };
  assert.equal(compileAsset(make([ok])).animations!.length, 1);
  assert.throws(() => compileAsset(make([ok], false)), /rig/);
  assert.throws(() => compileAsset(make("nope")), /array/);
  assert.throws(() => compileAsset(make([ok, ok])), /duplicate/);
  assert.throws(() => compileAsset(make([{ ...ok, duration: 0 }])), /duration/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [] }])), /tracks/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ ...track, bone: "tail" }] }])), /unknown bone/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ ...track, keys: [] }] }])), /keys/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ ...track, path: "scale" }] }])), /path/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ bone: "head", keys: [{ t: 1, rot: [0, 0, 0] }, { t: 0.5, rot: [0, 0, 0] }] }] }])), /sorted/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ bone: "head", keys: [{ t: 2, rot: [0, 0, 0] }] }] }])), /within/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ bone: "head", keys: [{ t: 0, rot: [0, NaN, 0] }] }] }])), /Euler/);
  assert.throws(() => compileAsset(make([{ ...ok, tracks: [{ bone: "pelvis", path: "translation", keys: [{ t: 0, pos: [0, 0] }] }] }])), /translation/);
});

test("humanoidVariation is seed-deterministic, bounded and varied", () => {
  const rnd = seededRandom(42);
  const a = rnd(), b = rnd();
  assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1 && a !== b);
  assert.deepEqual(seededRandom(42)(), a, "PRNG deterministic");
  assert.notEqual(seededRandom(43)(), a);
  assert.throws(() => seededRandom(NaN), /finite/);

  const v1 = humanoidVariation(7, { base: POSE, amplitude: 0.35 });
  const v1b = humanoidVariation(7, { base: POSE, amplitude: 0.35 });
  assert.deepEqual(v1, v1b, "same seed → same variant");
  assert.equal(v1.name, "variant_7");
  assert.ok(v1.height >= 1.8 * 0.94 - 1e-9 && v1.height <= 1.8 * 1.06 + 1e-9);
  assert.match(v1.palette.skin, /^#[0-9a-f]{6}$/);
  assert.match(v1.palette.cloth, /^#[0-9a-f]{6}$/);
  assert.match(v1.palette.gear, /^#[0-9a-f]{6}$/);
  // Jitter is bounded around the base pose.
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(v1.pose.torso![k] - POSE.torso![k]) <= 0.11 * 0.35 + 1e-9);
    assert.ok(Math.abs(v1.pose.kneeL![k] - POSE.kneeL![k]) <= 0.06 * 0.35 + 1e-9);
    assert.ok(Math.abs(v1.pose.ankleR![k] - POSE.ankleR![k]) <= 0.06 * 0.35 + 1e-9);
  }
  // Different seeds give different variants; multiple seeds all vary.
  const seeds = [1, 2, 3, 7, 12, 99];
  const variants = seeds.map((s) => humanoidVariation(s, { base: POSE }));
  assert.ok(new Set(variants.map((v) => JSON.stringify(v.pose))).size >= seeds.length - 1);
  assert.ok(new Set(variants.map((v) => v.height.toFixed(4))).size >= 3);
  assert.ok(new Set(variants.map((v) => v.palette.cloth)).size >= 2);
  // Amplitude 0 = unchanged base pose.
  const zero = humanoidVariation(5, { base: POSE, amplitude: 0 });
  for (let k = 0; k < 3; k++) {
    assert.equal(zero.pose.torso![k], POSE.torso![k]);
    assert.equal(zero.pose.hipR![k], POSE.hipR![k]);
  }
  // Variants actually solve into valid humanoids.
  const lm = humanoidLandmarks({ pose: variants[0].pose, height: variants[0].height });
  assert.ok(Math.abs(lm.height - variants[0].height) < 1e-6);
  assert.throws(() => humanoidVariation(1, { amplitude: 2 }), /amplitude/);
  assert.throws(() => humanoidVariation(1, { heightRange: [1.1, 0.9] }), /heightRange/);
  void assert.ok(humanoidVariation(0).name === "variant_0");
});
