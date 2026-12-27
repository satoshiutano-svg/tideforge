// Phase 2 gate: SDF sculpting + surface-nets mesher, humanoid base landmarks,
// cloth/garment generators, hard-surface gear kits and a full kit-bashed
// gear mannequin recipe (compile, checks, GLB validation, tiny render).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compileAsset, buildGlb, validateGlbStructure, runChecks, prepareScene, renderViewPrepared,
  sphere, mergeGeometries, transformGeometry,
  sdSphere, sdBox, sdCapsule, sdEllipsoid, sdTorus, sdCylinder, sdfUnion, sdfSmoothUnion,
  sdfSmoothIntersect, sdfSmoothSubtract, sdfOnion, sdfMirrorX, sdfDisplace, sdfOffset, sdfMesh,
  humanoidLandmarks, humanoidBase, bodyRegionMask, applyPoseFrame, quatFromBasis,
  foldDisplacement, garmentShell, garmentTube, clothPanel, collar, garmentProfile,
  buckle, zipper, strap, molleWebbing, magPouch, tacticalVest, tacticalBelt, helmet, backpack,
  rifle, kneePad, boots, singleBoot,
  type Geometry, type KitPiece, type Vec3, type HumanoidPose,
} from "../src/index.ts";
import { evaluateRecipeSource } from "../src/build.ts";

const KIT_RECIPE = `
import {
  defineAsset, group, part, transformGeometry, materialPreset,
  humanoidBase, bodyRegionMask, applyPoseFrame, garmentShell, zipper,
  tacticalVest, tacticalBelt, helmet, backpack, rifle, kneePad, singleBoot,
  type KitPiece, type PoseFrame, type SceneChild, type Transform, type Vec3, type HumanoidPose,
} from "tideforge";

const POSE: HumanoidPose = {
  torso: [0.12, 0.18, 0],
  head: [0.02, -0.12, 0.02],
  hipL: [-0.34, 0, -0.08], kneeL: [0.38, 0, 0], ankleL: [-0.03, -0.15, 0],
  hipR: [0.17, 0, 0.11], kneeR: [0.36, 0, 0], ankleR: [-0.26, 0.22, 0],
  handR: { wrist: [0.17, 1.10, 0.10], pole: [0.55, -0.35, -0.45] },
  handL: { wrist: [-0.11, 1.00, 0.30], pole: [-0.65, -0.35, -0.2] },
};

function matFor(hint: string | undefined): string {
  switch (hint) {
    case "skin": return "skin";
    case "fabric": return "fabric";
    case "metal": return "metal";
    case "gunmetal": return "gunmetal";
    case "steel": return "steel";
    case "leather": return "glove";
    case "rubber": return "rubber";
    case "glass": return "glass";
    case "dark": return "dark";
    default: return "polymer";
  }
}
const frameAt = (frame: PoseFrame, pos: Vec3): Transform => ({ pos: applyPoseFrame(frame, pos), quat: frame.quat });
const kitParts = (prefix: string, pieces: KitPiece[], xf: Transform = {}): SceneChild[] =>
  pieces.map((p) => part(prefix + "_" + p.name, p.geometry, matFor(p.material), xf));

export default defineAsset({
  name: "character_kit_probe",
  title: "Character Kit Probe",
  description: "Compact test-only mannequin: SDF body, garments, tactical kits, boots and rifle.",
  units: "meters",
  background: "#14171b",
  palette: {
    skin: materialPreset("skin", { color: "#a97e60", roughness: 0.62 }),
    eyeWhite: { color: "#b3a99c", roughness: 0.28, metallic: 0 },
    iris: { color: "#4a3520", roughness: 0.2, metallic: 0 },
    pupil: { color: "#050505", roughness: 0.12, metallic: 0 },
    hair: { color: "#241b15", roughness: 0.78, metallic: 0 },
    jacket: materialPreset("ripstop", { color: "#4c5840", maps: { normalScale: 0.2 } }),
    pants: materialPreset("camo"),
    fabric: materialPreset("nylon", { color: "#65563d" }),
    polymer: materialPreset("polymer", { color: "#1e2226", roughness: 0.5 }),
    rubber: materialPreset("rubber"),
    glove: materialPreset("leatherBlack", { color: "#3a332c" }),
    gunmetal: materialPreset("gunmetal"),
    steel: materialPreset("steel"),
    metal: materialPreset("gunmetal", { color: "#6b7078" }),
    glass: materialPreset("glass"),
    dark: { color: "#050607", roughness: 0.92, metallic: 0 },
  },
  budget: { triangles: 320000, bytes: 14_000_000, parts: 200, maxDimension: 3, textureCount: 24, textureBytes: 2_500_000 },
  views: {
    hero: { eye: [1.55, 1.18, 3.5], target: [0.0, 0.9, 0.02], fov: 32 },
  },
  build: () => {
    const base = humanoidBase({ resolution: 48, headResolution: 56, handResolution: 16, footResolution: 14, pose: POSE });
    const lm = base.landmarks;
    const fr = lm.frames;
    const jacket = garmentShell(base.body, {
      offset: 0.013, thickness: 0.006,
      keep: bodyRegionMask(lm, { torsoHem: 0.10, sleeves: 0.88, excludeHead: 0.168 }),
      folds: { amplitude: 0.0036, frequency: 17, axis: "y", seed: 5, noise: 0.22 },
    });
    const pants = garmentShell(base.body, {
      offset: 0.016, thickness: 0.005,
      keep: bodyRegionMask(lm, { torso: false, sleeves: false, legs: 0.92 }),
      folds: { amplitude: 0.004, frequency: 23, axis: "y", seed: 11, noise: 0.2 },
    });
    const zip = transformGeometry(zipper(
      [[0, 0.975, 0.148], [0, 1.06, 0.15], [0, 1.14, 0.146], [0, 1.24, 0.152], [0, 1.36, 0.162], [0, 1.46, 0.158], [0, 1.505, 0.12]],
      { tapeWidth: 0.019, tapeThickness: 0.0022, toothSpacing: 0.006, up: [0, 0, 1] },
    ), frameAt(fr.torso, [0, 0, 0]));
    const gloves = garmentShell(base.hands, { offset: 0.0035, thickness: 0.002 });
    const vestPieces = tacticalVest({
      topY: 0.13, plateWidth: 0.30, plateLength: 0.335, frontZ: 0.150, backZ: 0.170,
      magPouches: 3, molleRows: 4, waistRx: 0.180, waistRz: 0.142, strapLift: 0.022,
    });
    const beltPieces = tacticalBelt({ rx: 0.2, rz: 0.148, height: 0.055, thickness: 0.008 });
    const helmetPieces = helmet({ radii: [0.112, 0.108, 0.135], resolution: 20, chinStrap: false });
    const packPieces = backpack({ width: 0.29, height: 0.42, depth: 0.16, molleRows: 3 });
    const padPieces = kneePad({ radii: [0.09, 0.105, 0.07], resolution: 18 });
    const bootPieces = singleBoot({ shaftHeight: 0.245, resolution: 20 });
    const riflePieces = rifle({ optic: "holo", suppressor: true, backupSights: true });
    const beltY = 0.978 + (lm.pelvis[1] - 0.965);
    return [
      group("soldier", [
        part("body", base.body, "skin"),
        part("head", base.head, "skin"),
        part("eyes", base.eyes, "eyeWhite"),
        part("pupils", base.pupils, "pupil"),
        part("hair", base.hair, "hair"),
      ]),
      group("outfit", [
        part("jacket", jacket, "jacket"),
        part("pants", pants, "pants"),
        part("jacket_zipper", zip, "metal"),
        part("glove_shell", gloves, "glove"),
      ]),
      group("vest", kitParts("vest", vestPieces, frameAt(fr.torso, [0, 1.34, 0.005]))),
      group("belt", kitParts("belt", beltPieces, { pos: [0, beltY, 0] })),
      group("helmet", kitParts("helmet", helmetPieces, frameAt(fr.head, [0, 1.705, 0.006]))),
      group("backpack", kitParts("pack", packPieces, frameAt(fr.torso, [0, 1.28, -0.212]))),
      group("knee_pads", [
        ...kitParts("kneepad_r", padPieces, frameAt(fr.kneeR, [0, 0, 0.012])),
        ...kitParts("kneepad_l", padPieces, frameAt(fr.kneeL, [0, 0, 0.012])),
      ]),
      group("boots", [
        ...kitParts("boot_r", bootPieces, { pos: fr.footR.pos, quat: fr.footR.quat }),
        ...kitParts("boot_l", bootPieces, { pos: fr.footL.pos, quat: fr.footL.quat }),
      ]),
      group("rifle", kitParts("rifle", riflePieces, { pos: [lm.wristR[0], lm.wristR[1] + 0.086, lm.wristR[2] + 0.012] })),
    ];
  },
});
`;

function assertValidGeometry(g: Geometry, label: string): void {
  const vCount = g.positions.length / 3;
  assert.ok(g.indices.length > 0, `${label}: has triangles`);
  assert.equal(g.indices.length % 3, 0, `${label}: indices divisible by 3`);
  assert.ok(g.indices.length / 3 >= 4, `${label}: at least 4 triangles`);
  assert.equal(g.positions.length % 3, 0, `${label}: positions xyz`);
  assert.equal(g.normals.length, g.positions.length, `${label}: normals match positions`);
  assert.equal(g.indices.length % 3, 0, `${label}: triangle indices`);
  for (let i = 0; i < g.positions.length; i++) assert.ok(Number.isFinite(g.positions[i]), `${label}: finite position ${i}`);
  for (let i = 0; i < g.positions.length; i += 3) {
    const l = Math.hypot(g.normals[i], g.normals[i + 1], g.normals[i + 2]);
    assert.ok(Math.abs(l - 1) < 0.01, `${label}: unit normal at vertex ${i / 3} (${l})`);
  }
  assert.ok(g.uv, `${label}: has uv`);
  assert.equal(g.uv.length, vCount * 2, `${label}: uv length`);
  for (let i = 0; i < g.uv.length; i++) assert.ok(Number.isFinite(g.uv[i]), `${label}: finite uv ${i}`);
  for (let i = 0; i < g.indices.length; i++) {
    const idx = g.indices[i];
    assert.ok(Number.isInteger(idx) && idx >= 0 && idx < vCount, `${label}: index ${idx} in range`);
  }
}

function bounds(g: Geometry): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = g.positions[i + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  return { min, max };
}

function triCount(g: Geometry): number {
  return g.indices.length / 3;
}

function assertPieceSet(pieces: KitPiece[], label: string, minPieces = 1): void {
  assert.ok(Array.isArray(pieces), `${label}: array`);
  assert.ok(pieces.length >= minPieces, `${label}: >= ${minPieces} pieces (got ${pieces.length})`);
  const names = new Set<string>();
  for (const p of pieces) {
    assert.ok(typeof p.name === "string" && p.name.length > 0, `${label}: piece name`);
    assert.ok(!names.has(p.name), `${label}: duplicate piece name ${p.name}`);
    names.add(p.name);
    assert.ok(typeof p.material === "string" && p.material.length > 0, `${label}: ${p.name} material hint`);
    assertValidGeometry(p.geometry, `${label}.${p.name}`);
  }
}

// ---------------------------------------------------------------------------
// SDF primitives, CSG ops and surface-nets mesher
// ---------------------------------------------------------------------------

test("SDF primitives return accurate signed distances and deterministic fields", () => {
  const s = sdSphere([1, 2, 3], 0.5);
  assert.ok(Math.abs(s(1, 2, 3) + 0.5) < 1e-9);
  assert.ok(Math.abs(s(1.5, 2, 3)) < 1e-9);
  assert.ok(Math.abs(s(2, 2, 3) - 0.5) < 1e-9);
  assert.ok(s(1, 2, 3) === s(1, 2, 3), "deterministic");

  const b = sdBox([0, 0, 0], [0.5, 0.25, 0.1], { round: 0.05 });
  assert.ok(Math.abs(b(0, 0, 0) + 0.1) < 1e-9, "box centre distance is the smallest half extent");
  assert.ok(Math.abs(b(0.55, 0, 0) - 0.05) < 1e-9, "rounded box face");
  const bRot = sdBox([0, 0, 0], [0.5, 0.1, 0.1], { rot: [0, 0, Math.PI / 2] });
  assert.ok(bRot(0, 0.45, 0) < 0, "rotated box covers +Y");
  assert.ok(bRot(0.45, 0, 0) > 0, "rotated box clears +X");

  const cap = sdCapsule([0, 0, 0], [0, 1, 0], 0.2, 0.1);
  assert.ok(Math.abs(cap(0, 0, 0) + 0.2) < 1e-9);
  assert.ok(Math.abs(cap(0, 1, 0) + 0.1) < 1e-9);
  assert.ok(Math.abs(cap(0.3, 0.5, 0) - 0.15) < 0.02, "tapered radius halfway");

  const e = sdEllipsoid([0, 0, 0], [1, 0.5, 0.25]);
  assert.ok(e(0, 0, 0) < 0);
  assert.ok(Math.abs(e(1, 0, 0)) < 0.02, "ellipsoid surface on x axis");
  assert.ok(Math.abs(e(0, 0.5, 0)) < 0.02, "ellipsoid surface on y axis");

  const c = sdCylinder([0, 0, 0], 0.4, 0.5, { round: 0.05 });
  assert.ok(c(0, 0, 0) < 0);
  assert.ok(c(0, 0.56, 0) > 0);
  assert.ok(sdTorus([0, 0, 0], 0.5, 0.1)(0.5, 0, 0) < 0);
  assert.ok(Math.abs(sdTorus([0, 0, 0], 0.5, 0.1)(0.6, 0, 0)) < 1e-9);

  assert.throws(() => sdSphere([0, 0, 0], 0), /radius/);
  assert.throws(() => sdBox([0, 0, 0], [1, 0, 1]), /half/);
  assert.throws(() => sdfMesh(sdSphere([0, 0, 0], 1), { min: [0, 0, 0], max: [1, 0, 1] }), /greater/);
});

test("SDF boolean, mirror, displace and offset ops stay deterministic", () => {
  const a = sdSphere([-0.3, 0, 0], 0.5);
  const b = sdSphere([0.3, 0, 0], 0.5);
  const u = sdfUnion(a, b);
  const su = sdfSmoothUnion(a, b, 0.2);
  const si = sdfSmoothIntersect(a, b, 0.1);
  const ss = sdfSmoothSubtract(a, b, 0.1);
  // Union contains both lobes; smooth union fills the crease.
  assert.ok(u(0, 0, 0) < 0 && su(0, 0, 0) < 0 && si(0, 0, 0) < 0);
  assert.ok(Math.abs(u(0.0, 0, 0) - a(0, 0, 0)) < 1e-9);
  assert.ok(ss(-0.6, 0, 0) < 0, "left lobe kept");
  assert.ok(ss(0.6, 0, 0) > 0, "right lobe subtracted");
  // Union is symmetric in z, mirror keeps X symmetry, onion hollows the centre.
  assert.ok(Math.abs(u(0.1, 0.2, 0.3) - u(0.1, 0.2, -0.3)) < 1e-9);
  const m = sdfMirrorX(sdSphere([0.4, 0, 0], 0.2));
  assert.ok(m(0.4, 0, 0) < 0 && m(-0.4, 0, 0) < 0 && m(0, 0, 0) > 0);
  const ring = sdfOnion(sdSphere([0, 0, 0], 0.5), 0.08);
  assert.ok(ring(0, 0, 0) > 0, "onion is hollow");
  assert.ok(ring(0, 0.46, 0) < 0, "onion keeps the shell");
  assert.ok(ring(0, 0.6, 0) > 0);
  const off = sdfOffset(sdSphere([0, 0, 0], 0.5), 0.1);
  assert.ok(Math.abs(off(0.6, 0, 0)) < 1e-9);
  const disp = sdfDisplace(sdSphere([0, 0, 0], 0.5), (x, y) => 0.05 * Math.sin(y * 40));
  assert.ok(Math.abs(disp(0.6, 0.04, 0) - (0.6 ** 2 + 0.04 ** 2) ** 0.5 + 0.5 + 0.05 * Math.sin(1.6)) < 1e-9);
  assert.ok(Math.abs(sdfDisplace(sdSphere([0, 0, 0], 0.5), 0.1)(0.6, 0, 0)) < 1e-9);
  assert.throws(() => sdfSmoothUnion(a, b, -1), /k/);
});

test("sdfMesh extracts an accurate closed sphere shell and rejects empty fields", () => {
  const sdf = sdSphere([0, 0, 0], 0.5);
  const opts = { min: [-0.6, -0.6, -0.6] as [number, number, number], max: [0.6, 0.6, 0.6] as [number, number, number], resolution: 20 };
  const g = sdfMesh(sdf, opts);
  assertValidGeometry(g, "sdf sphere");
  assert.ok(triCount(g) > 500 && triCount(g) < 3000, `sphere triangle count (${triCount(g)})`);
  // Vertices lie on the iso surface, normals point radially out.
  let maxOut = 0, minIn = 9, badNormals = 0;
  for (let i = 0; i < g.positions.length; i += 3) {
    const px = g.positions[i], py = g.positions[i + 1], pz = g.positions[i + 2];
    const r = Math.hypot(px, py, pz);
    if (r > maxOut) maxOut = r;
    if (r < minIn) minIn = r;
    const nd = (px * g.normals[i] + py * g.normals[i + 1] + pz * g.normals[i + 2]) / r;
    if (nd < 0.985) badNormals++;
  }
  assert.ok(maxOut <= 0.5 + 0.01 && minIn >= 0.5 - 0.01, `sphere surface accuracy ${minIn}..${maxOut}`);
  assert.equal(badNormals, 0, "all normals point radially outward");
  // Winding: every triangle's geometric normal agrees with its vertex normals.
  let flipped = 0;
  for (let t = 0; t < g.indices.length; t += 3) {
    const a = g.indices[t], b = g.indices[t + 1], c = g.indices[t + 2];
    const ux = g.positions[b * 3] - g.positions[a * 3], uy = g.positions[b * 3 + 1] - g.positions[a * 3 + 1], uz = g.positions[b * 3 + 2] - g.positions[a * 3 + 2];
    const vx = g.positions[c * 3] - g.positions[a * 3], vy = g.positions[c * 3 + 1] - g.positions[a * 3 + 1], vz = g.positions[c * 3 + 2] - g.positions[a * 3 + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const avgNx = g.normals[a * 3] + g.normals[b * 3] + g.normals[c * 3];
    const avgNy = g.normals[a * 3 + 1] + g.normals[b * 3 + 1] + g.normals[c * 3 + 1];
    const avgNz = g.normals[a * 3 + 2] + g.normals[b * 3 + 2] + g.normals[c * 3 + 2];
    if (fx * avgNx + fy * avgNy + fz * avgNz < 0) flipped++;
  }
  assert.equal(flipped, 0, "outward winding");

  const again = sdfMesh(sdf, opts);
  assert.deepEqual([...again.positions], [...g.positions]);
  assert.deepEqual([...again.indices], [...g.indices]);

  // Explicit grid, project=false still meshes.
  const coarse = sdfMesh(sdf, { min: [-0.6, -0.6, -0.6], max: [0.6, 0.6, 0.6], resolution: [10, 10, 10], project: false });
  assert.ok(triCount(coarse) > 100);

  // No surface crossing -> error; oversized grid -> error.
  assert.throws(() => sdfMesh((x, y, z) => 1 + Math.abs(x) + Math.abs(y) + Math.abs(z), { min: [-1, -1, -1], max: [1, 1, 1], resolution: 8 }), /no surface/);
  assert.throws(() => sdfMesh(sdf, { min: [-1, -1, -1], max: [1, 1, 1], resolution: [200, 200, 200] }), /safety limit|grid too large/);
  assert.throws(() => sdfMesh(sdf, { min: [-1, -1, -1], max: [1, 1, 1], resolution: 3 }), /resolution/);
});

// ---------------------------------------------------------------------------
// Humanoid base + landmarks
// ---------------------------------------------------------------------------

test("humanoid landmarks scale, mirror and swing arms with armAngle", () => {
  const lm = humanoidLandmarks();
  assert.equal(lm.height, 1.8);
  assert.equal(lm.head[1], 1.705);
  assert.ok(Math.abs(lm.shoulderL[0] + lm.shoulderR[0]) < 1e-12);
  assert.ok(Math.abs(lm.wristL[0] + lm.wristR[0]) < 1e-12);
  assert.ok(lm.wristR[0] > 0.5 && lm.wristR[1] < 1.2, "default A-pose wrist position");

  const tPose = humanoidLandmarks({ armAngle: Math.PI / 2 });
  assert.ok(Math.abs(tPose.wristR[1] - tPose.shoulderR[1]) < 1e-9, "T-pose wrist level with shoulder");
  assert.ok(Math.abs(tPose.wristR[0] - (tPose.shoulderR[0] + 0.57)) < 1e-9);
  const down = humanoidLandmarks({ armAngle: 0 });
  assert.ok(Math.abs(down.wristR[0] - down.shoulderR[0]) < 1e-9);
  assert.ok(down.wristR[1] < 0.95);

  const tall = humanoidLandmarks({ height: 1.98 });
  assert.ok(Math.abs(tall.head[1] - 1.705 * 1.1) < 1e-9);
  assert.ok(Math.abs(tall.kneeR[1] - 0.505 * 1.1) < 1e-9);
  assert.ok(Math.abs(tall.wristR[0] - lm.wristR[0] * 1.1) < 1e-9);

  assert.throws(() => humanoidLandmarks({ height: 0.1 }), /height/);
  assert.throws(() => humanoidLandmarks({ armAngle: -0.1 }), /armAngle/);
  assert.throws(() => humanoidLandmarks({ armAngle: 2 }), /armAngle/);
});

test("humanoidBase sculpts head, body, hands and feet deterministically", () => {
  const opts = { resolution: 34, headResolution: 20, handResolution: 14, footResolution: 14 };
  const base = humanoidBase(opts);
  for (const part of [base.body, base.head, base.hands, base.feet]) {
    assertValidGeometry(part, "humanoidBase part");
  }
  const b = bounds(base.body), h = bounds(base.head), hands = bounds(base.hands), feet = bounds(base.feet);
  assert.ok(b.min[1] >= -0.01 && b.max[1] <= 1.68, `body height ${b.min[1]}..${b.max[1]}`);
  assert.ok(b.max[0] > 0.5 && b.min[0] < -0.5, "A-pose arms extend beyond torso");
  assert.ok(Math.abs(b.min[0] + b.max[0]) < 0.03, "body symmetric in X");
  assert.ok(h.min[1] > 1.56 && h.max[1] < 1.84, `head height ${h.min[1]}..${h.max[1]}`);
  assert.ok(h.max[2] > 0.09 && h.min[2] < -0.05, "head has nose and cranium depth");
  assert.ok(hands.min[0] < -0.5 && hands.max[0] > 0.5, "both hands at wrist ends");
  assert.ok(Math.abs(hands.min[0] + hands.max[0]) < 0.01, "hands mirrored");
  assert.ok(feet.min[1] >= -0.005 && feet.max[1] < 0.17, `feet on ground (${feet.min[1]}..${feet.max[1]})`);
  assert.ok(Math.abs(feet.min[0] + feet.max[0]) < 0.01, "feet mirrored");
  assert.ok(triCount(base.body) > 800, `body has triangles (${triCount(base.body)})`);

  const again = humanoidBase(opts);
  assert.deepEqual([...again.body.positions], [...base.body.positions], "body deterministic");
  assert.deepEqual([...again.head.positions], [...base.head.positions], "head deterministic");
  assert.deepEqual([...again.hands.indices], [...base.hands.indices], "hands deterministic");
  assert.deepEqual([...again.feet.indices], [...base.feet.indices], "feet deterministic");

  assert.throws(() => humanoidBase({ resolution: 4 }), /resolution/);
  assert.throws(() => humanoidBase({ headResolution: 999 }), /headResolution/);
});

// ---------------------------------------------------------------------------
// Garments: folds, shells, tubes, panels, collars
// ---------------------------------------------------------------------------

test("foldDisplacement is smooth, deterministic, maskable and validated", () => {
  const p: [number, number, number] = [0.1, 1.2, 0.05];
  const o = { amplitude: 0.01, frequency: 18, seed: 3 };
  const a = foldDisplacement(p, o);
  assert.equal(a, foldDisplacement(p, o), "deterministic");
  assert.ok(Math.abs(a) <= 0.01 * (0.74 + 0.33) + 1e-9, "bounded by amplitude");
  assert.equal(foldDisplacement(p, { ...o, amplitude: 0 }), 0);
  assert.equal(foldDisplacement(p, { ...o, mask: () => 0 }), 0);
  assert.notEqual(foldDisplacement(p, { ...o, seed: 9 }), a);
  assert.notEqual(foldDisplacement(p, { ...o, axis: "x" }), a);
  assert.ok(Number.isFinite(foldDisplacement(p, { ...o, noise: 1 })));
  assert.throws(() => foldDisplacement(p, { frequency: 0 }), /frequency/);
  assert.throws(() => foldDisplacement(p, { noise: 3 }), /noise/);
  assert.throws(() => foldDisplacement(p, { amplitude: Number.NaN }), /amplitude/);
});

test("garmentShell offsets, folds, filters and solidifies cloth over a base", () => {
  const base = sphere({ radius: 0.25, widthSegments: 24, heightSegments: 16 });
  const full = garmentShell(base, { offset: 0.02, thickness: 0.006 });
  assertValidGeometry(full, "garment shell");
  const fb = bounds(full);
  assert.ok(Math.abs(fb.max[0] - (0.25 + 0.02 + 0.006)) < 0.004, `outer radius offset (${fb.max[0]})`);
  let maxR = 0, minR = 9;
  for (let i = 0; i < full.positions.length; i += 3) {
    const r = Math.hypot(full.positions[i], full.positions[i + 1], full.positions[i + 2]);
    if (r > maxR) maxR = r;
    if (r < minR) minR = r;
  }
  assert.ok(maxR <= 0.25 + 0.02 + 0.006 + 0.002, `outer surface ${maxR}`);
  assert.ok(minR >= 0.25 + 0.02 - 0.002, `inner shell ${minR}`);

  const single = garmentShell(base, { offset: 0.02, thickness: 0 });
  assert.ok(triCount(single) < triCount(full), "solidify adds inner faces");

  const half = garmentShell(base, { offset: 0.01, thickness: 0.004, keep: (p) => p[1] > 0.02, folds: { amplitude: 0.004, seed: 2 } });
  assertValidGeometry(half, "kept garment shell");
  assert.ok(triCount(half) < triCount(full), "keep predicate removes triangles");
  assert.ok(bounds(half).min[1] > -0.02, "kept region above cutoff");

  // Folds perturb the surface beyond a smooth offset.
  const smooth = garmentShell(base, { offset: 0.02, thickness: 0, folds: false });
  const folded = garmentShell(base, { offset: 0.02, thickness: 0, folds: { amplitude: 0.008, frequency: 20, seed: 4 } });
  const spread = (g: Geometry): number => {
    const rs: number[] = [];
    for (let i = 0; i < g.positions.length; i += 3) rs.push(Math.hypot(g.positions[i], g.positions[i + 1], g.positions[i + 2]));
    const mean = rs.reduce((s, v) => s + v, 0) / rs.length;
    return Math.sqrt(rs.reduce((s, v) => s + (v - mean) ** 2, 0) / rs.length);
  };
  assert.ok(spread(folded) > spread(smooth) + 0.002, "folds add visible relief");

  const again = garmentShell(base, { offset: 0.01, thickness: 0.004, keep: (p) => p[1] > 0.02, folds: { amplitude: 0.004, seed: 2 } });
  assert.deepEqual([...again.positions], [...half.positions], "deterministic");
  assert.throws(() => garmentShell(base, { offset: -1 }), /offset/);
  assert.throws(() => garmentShell(base, { keep: () => false }), /removed every triangle/);
  const empty: Geometry = { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), uv: new Float32Array(0) };
  assert.throws(() => garmentShell(empty, {}), /empty/);
});

test("garmentTube lofts profiles with arcs, caps, UVs and thickness", () => {
  const profile = [
    { y: 0, rx: 0.1, rz: 0.08 },
    { y: 0.1, rx: 0.12, rz: 0.09 },
    { y: 0.2, rx: 0.1, rz: 0.08 },
  ];
  const tube = garmentTube({ profile, segments: 16 });
  assertValidGeometry(tube, "garment tube");
  const b = bounds(tube);
  assert.ok(Math.abs(b.min[0] + 0.12) < 1e-6 && Math.abs(b.max[0] - 0.12) < 1e-6, "rx radius");
  assert.ok(Math.abs(b.min[2] + 0.09) < 1e-6 && Math.abs(b.max[2] - 0.09) < 1e-6, "rz radius");
  assert.ok(Math.abs(b.min[1]) < 1e-6 && Math.abs(b.max[1] - 0.2) < 1e-6, "profile height");
  assert.equal(triCount(tube), 16 * 2 * 2, "two rings of quads");

  const capped = garmentTube({ profile, segments: 16, capTop: true, capBottom: true });
  assertValidGeometry(capped, "capped tube");
  assert.equal(triCount(capped), 16 * 2 * 2 + 32, "caps add two fans");
  assert.ok(triCount(garmentTube({ profile, segments: 16, capTop: true })) === 16 * 4 + 16);

  const half = garmentTube({ profile, segments: 16, arcStart: 0, arcLength: Math.PI });
  assertValidGeometry(half, "half tube");
  assert.ok(bounds(half).min[0] > -1e-6, "arc from front to back stays on +X");
  assert.ok(bounds(half).min[2] < -0.085 && bounds(half).max[2] > 0.085, "arc spans front to back");

  const solid = garmentTube({ profile, segments: 16, thickness: 0.006 });
  assert.ok(triCount(solid) > triCount(tube) * 1.5, "thickness solidifies");
  const folded = garmentTube({ profile, segments: 24, folds: { amplitude: 0.005, seed: 5 } });
  assertValidGeometry(folded, "folded tube");

  const again = garmentTube({ profile, segments: 16 });
  assert.deepEqual([...again.positions], [...tube.positions]);
  assert.throws(() => garmentTube({ profile: [profile[0]] }), /at least 2/);
  assert.throws(() => garmentTube({ profile, arcLength: 0 }), /arcLength/);
  assert.throws(() => garmentTube({ profile, segments: 2 }), /segments/);

  const generated = garmentProfile(0, 1, 4, (t) => [0.1 + t * 0.05, 0.1 - t * 0.02], () => [0, 0.01]);
  assert.equal(generated.length, 5);
  assert.ok(Math.abs(generated[4].rx - 0.15) < 1e-9 && Math.abs(generated[4].rz - 0.08) < 1e-9);
  assert.equal(generated[2].cz, 0.01);
  assert.throws(() => garmentProfile(0, 0, 4, () => [0.1, 0.1]), /distinct/);
});

test("clothPanel and collar build draped and standing cloth shapes", () => {
  const panel = clothPanel({ width: 0.3, height: 0.4, segments: [6, 5], thickness: 0 });
  assertValidGeometry(panel, "cloth panel");
  const pb = bounds(panel);
  assert.ok(Math.abs(pb.max[0] - 0.15) < 1e-6 && Math.abs(pb.min[0] + 0.15) < 1e-6, "panel width");
  assert.ok(Math.abs(pb.max[1]) < 1e-6 && Math.abs(pb.min[1] + 0.4) < 1e-6, "panel hangs from top");
  assert.equal(triCount(panel), 6 * 5 * 2);
  const centered = clothPanel({ width: 0.3, height: 0.4, segments: [6, 5], thickness: 0, origin: "center" });
  assert.ok(Math.abs(bounds(centered).min[1] + 0.2) < 1e-6 && Math.abs(bounds(centered).max[1] - 0.2) < 1e-6);

  const tapered = clothPanel({ width: 0.4, height: 0.3, segments: [4, 4], taper: 0.5, thickness: 0, drape: 0.05, curveRadius: 0.3 });
  const tb = bounds(tapered);
  assert.ok(tb.max[2] > 0.03, "drape bulges forward at the bottom");
  assert.ok(tb.min[2] < -0.005, "curveRadius wraps sides backward");
  const bottom = [];
  for (let i = 0; i < tapered.positions.length; i += 3) if (tapered.positions[i + 1] < -0.299) bottom.push(tapered.positions[i]);
  assert.ok(Math.max(...bottom) - Math.min(...bottom) < 0.21, "tapered bottom narrower than top");

  const thick = clothPanel({ width: 0.2, height: 0.2, segments: [4, 4], thickness: 0.005, folds: { amplitude: 0.004, seed: 6 } });
  assertValidGeometry(thick, "thick folded panel");
  assert.ok(triCount(thick) > triCount(panel));
  assert.throws(() => clothPanel({ width: 0, height: 1 }), /positive/);
  assert.throws(() => clothPanel({ width: 1, height: 1, segments: [0, 2] }), /segments/);

  const closed = collar({ center: [0, 1.5, 0], rx: 0.085, rz: 0.08, height: 0.06, flare: 1.2, thickness: 0.005 });
  assertValidGeometry(closed, "collar");
  const cb = bounds(closed);
  assert.ok(cb.min[1] >= 1.495 && cb.max[1] <= 1.566, `collar height ${cb.min[1]}..${cb.max[1]}`);
  assert.ok(cb.max[0] > 0.095 && cb.min[0] < -0.095, "collar flares outward");
  const open = collar({ gap: Math.PI / 2, rx: 0.085, rz: 0.08, height: 0.06, flare: 1.2 });
  assertValidGeometry(open, "open collar");
  const openHalf = bounds(open);
  assert.ok(openHalf.max[2] < 0.078, "gap removes the front lip of the collar");
  assert.throws(() => collar({ gap: Math.PI * 2 }), /gap/);
  assert.throws(() => collar({ height: 0 }), /height/);
});

// ---------------------------------------------------------------------------
// Gear kit builders
// ---------------------------------------------------------------------------

test("straps, buckles, zippers and MOLLE hardware are valid deterministic solids", () => {
  const st = strap([[0, 0, 0], [0, 0.1, 0.04], [0, 0.2, 0]], { width: 0.04, thickness: 0.006 });
  assertValidGeometry(st, "strap");
  const sb = bounds(st);
  assert.ok(Math.abs(sb.max[0] - sb.min[0] - 0.04) < 0.003, "strap width across X");
  assert.ok(sb.max[1] > 0.19 && sb.max[1] < 0.24, "strap follows path");
  const loop = strap([[0.1, 0, 0], [0, 0, 0.1], [-0.1, 0, 0], [0, 0, -0.1]], { width: 0.03, closed: true });
  assertValidGeometry(loop, "closed strap loop");
  assert.throws(() => strap([[0, 0, 0]]), /at least 2/);
  assert.throws(() => strap([[0, 0, 0], [0, 1, 0]], { width: 0 }), /width/);

  const bk = buckle({ width: 0.04, height: 0.032, depth: 0.012 });
  assertValidGeometry(bk, "buckle");
  const bb = bounds(bk);
  assert.ok(Math.abs(bb.max[0] - 0.02) < 1e-3 && Math.abs(bb.min[0] + 0.02) < 1e-3, "buckle width");
  assert.ok(Math.abs(bb.max[1] - 0.016) < 1e-3, "buckle height");
  assert.ok(bb.max[2] - bb.min[2] <= 0.013, "buckle depth");
  assert.deepEqual([...buckle({ width: 0.04, height: 0.032, depth: 0.012 }).positions], [...bk.positions], "buckle deterministic");
  assert.throws(() => buckle({ width: -1 }), /width/);

  const zFull = zipper([[0, 0, 0], [0, 0.02, 0.08], [0, 0.0, 0.16]]);
  assertValidGeometry(zFull, "zipper");
  const zNoTeeth = zipper([[0, 0, 0], [0, 0.02, 0.08], [0, 0.0, 0.16]], { teeth: false });
  const zBare = zipper([[0, 0, 0], [0, 0.02, 0.08], [0, 0.0, 0.16]], { teeth: false, slider: false });
  assertValidGeometry(zNoTeeth, "zipper no teeth");
  assert.ok(triCount(zFull) > triCount(zNoTeeth) && triCount(zNoTeeth) > triCount(zBare), "teeth and slider add geometry");
  assert.ok(bounds(zFull).max[2] > 0.17 || bounds(zFull).min[2] < -0.02, "zipper extends past both ends");
  assert.throws(() => zipper([[0, 0, 0], [0, 0, 1]], { toothSpacing: 0 }), /toothSpacing/);

  const molle = molleWebbing({ width: 0.15, rows: 3, columns: 5, rowSpacing: 0.04 });
  assertValidGeometry(molle, "molle webbing");
  const mb = bounds(molle);
  assert.ok(Math.abs(mb.max[0] - 0.075) < 1e-6 && Math.abs(mb.min[0] + 0.075) < 1e-6, "molle panel width");
  assert.ok(mb.min[1] > -0.12 && mb.max[1] < 0.002, "rows stack downward");
  assert.ok(triCount(molle) > 3 * 5 * 12, "webbing bars present");
  assert.throws(() => molleWebbing({ width: 0.15, rows: 0 }), /rows/);
  assert.throws(() => molleWebbing({ width: 0.15, rows: 2, columns: 1 }), /columns/);
});

test("mag pouches, vest, belt, helmet, backpack and knee pads assemble valid kits", () => {
  const mp1 = magPouch();
  const mp2 = magPouch({ count: 2 });
  assertPieceSet(mp1, "magPouch", 4);
  assertPieceSet(mp2, "magPouch2", 4);
  assert.ok(bounds(mp2[0].geometry).max[0] - bounds(mp2[0].geometry).min[0] > bounds(mp1[0].geometry).max[0] - bounds(mp1[0].geometry).min[0] + 0.06, "two pouches span wider");
  assert.throws(() => magPouch({ count: 9 }), /count/);

  const vest = tacticalVest();
  assertPieceSet(vest, "tacticalVest", 15);
  const names = new Set(vest.map((p) => p.name));
  for (const n of ["vest_front", "vest_back", "vest_cummerbund", "vest_molle", "vest_straps", "vest_buckles", "vest_admin_pouch", "vest_zipper", "vest_radio", "mag_pouch_body", "mag_pouch_flap"]) {
    assert.ok(names.has(n), `vest has ${n}`);
  }
  const vb = bounds(mergeGeometries(vest.map((p) => p.geometry)));
  assert.ok(vb.max[0] < 0.32 && vb.min[0] > -0.32, "vest width within torso+arms");
  assert.ok(vb.max[2] > 0.2 && vb.min[2] < -0.2, "front and back plates");
  assert.ok(vb.max[1] < 0.32 && vb.min[1] > -0.3, "vest vertical span");
  const slim = tacticalVest({ magPouches: 0, adminPouch: false, radio: false, waistRx: 0.2, waistRz: 0.15 });
  assertPieceSet(slim, "tacticalVest slim", 8);
  assert.ok(!slim.some((p) => p.name.startsWith("mag_pouch") || p.name === "vest_admin_pouch" || p.name === "vest_radio" || p.name === "vest_radio_pouch"));
  const vestAgain = tacticalVest({ magPouches: 1, radio: false });
  const vestAgain2 = tacticalVest({ magPouches: 1, radio: false });
  assert.deepEqual([...vestAgain[0].geometry.positions], [...vestAgain2[0].geometry.positions], "vest deterministic");
  assert.throws(() => tacticalVest({ magPouches: 7 }), /magPouches/);
  assert.throws(() => tacticalVest({ strapLift: 5 }), /strapLift/);

  const belt = tacticalBelt();
  assertPieceSet(belt, "tacticalBelt", 2);
  const beltBare = tacticalBelt({ buckle: false });
  assert.equal(beltBare.length, 1);
  const beltB = bounds(belt[0].geometry);
  assert.ok(Math.abs(beltB.max[0] - 0.172) < 0.01 && Math.abs(beltB.max[2] - 0.13) < 0.01, "belt ellipse radii");

  const helm = helmet();
  assertPieceSet(helm, "helmet", 7);
  const hb = bounds(mergeGeometries(helm.map((p) => p.geometry)));
  assert.ok(hb.max[0] > 0.1 && hb.min[0] < -0.1, "helmet covers both sides");
  assert.ok(hb.max[1] > 0.13, "helmet dome rises above head centre");
  assert.ok(hb.min[1] < -0.12, "chin strap hangs below");
  const helmSlim = helmet({ chinStrap: false, counterweight: false, resolution: 18 });
  assert.ok(!helmSlim.some((p) => p.name === "helmet_chin_strap" || p.name === "helmet_counterweight"));
  const helmAgain = helmet({ resolution: 18 });
  const helmAgain2 = helmet({ resolution: 18 });
  assert.deepEqual([...helmAgain[0].geometry.positions], [...helmAgain2[0].geometry.positions], "helmet deterministic");
  assert.throws(() => helmet({ resolution: 5 }), /resolution/);
  assert.throws(() => helmet({ radii: [0.1, 0.01, 0.1] }), /radii/);

  const pack = backpack();
  assertPieceSet(pack, "backpack", 8);
  const pb = bounds(mergeGeometries(pack.map((p) => p.geometry)));
  assert.ok(pb.min[2] < -0.2 && pb.max[2] > 0, "pack extends backward");
  assert.ok(pb.max[1] > 0.2 && pb.min[1] < -0.2, "pack height");
  assert.ok(pb.max[0] < 0.22 && pb.min[0] > -0.22, "pack width");
  assert.ok(pack.some((p) => p.name === "pack_molle") && pack.some((p) => p.name === "pack_zippers"));
  assert.throws(() => backpack({ molleRows: 0 }), /molleRows/);

  const pad = kneePad();
  assertPieceSet(pad, "kneePad", 4);
  const kb = bounds(mergeGeometries(pad.map((p) => p.geometry)));
  assert.ok(kb.max[2] > 0.015 && kb.min[2] < -0.06, "pad in front, strap wraps back");
  assert.ok(kb.max[0] > 0.085 && kb.min[0] < -0.085, "pad spans knee width");
  assert.ok(pad.some((p) => p.name === "kneepad_cap" && triCount(p.geometry) > 500), "SDF cap meshed");
  assert.throws(() => kneePad({ resolution: 4 }), /resolution/);
});

test("rifle variants and boots produce coherent hard-surface kits", () => {
  const holo = rifle();
  assertPieceSet(holo, "rifle", 10);
  const hb = bounds(mergeGeometries(holo.map((p) => p.geometry)));
  assert.ok(hb.min[2] < -0.25 && hb.max[2] > 0.62, `rifle length ${hb.min[2]}..${hb.max[2]}`);
  assert.ok(hb.max[1] > 0.1 && hb.min[1] < -0.2, "rifle height spans optic and magazine/grip");
  const names = new Set(holo.map((p) => p.name));
  for (const n of ["rifle_receiver", "rifle_rail", "rifle_handguard", "rifle_barrel", "rifle_stock", "rifle_mag", "rifle_optic", "rifle_optic_lens"]) {
    assert.ok(names.has(n), `rifle has ${n}`);
  }
  const scope = rifle({ optic: "scope" });
  assertPieceSet(scope, "rifle scope", 10);
  assert.ok(scope.some((p) => p.name === "rifle_optic_lens"));
  const iron = rifle({ optic: "iron", backupSights: false, suppressor: false });
  assertPieceSet(iron, "rifle iron", 8);
  assert.ok(!iron.some((p) => p.name === "rifle_optic" || p.name === "rifle_optic_lens"), "iron sight build has no optic");
  const noSupp = rifle({ suppressor: false });
  assert.ok(triCount(mergeGeometries(noSupp.map((p) => p.geometry))) < triCount(mergeGeometries(holo.map((p) => p.geometry))), "suppressor adds geometry");
  const r2 = rifle();
  assert.deepEqual([...r2[0].geometry.positions], [...holo[0].geometry.positions], "rifle deterministic");
  assert.throws(() => rifle({ optic: "laser" as any }), /optic/);

  const bootsS = boots({ resolution: 18 });
  assertPieceSet(bootsS, "boots", 5);
  const bb = bounds(mergeGeometries(bootsS.map((p) => p.geometry)));
  assert.ok(bb.min[1] > -0.005 && bb.max[1] > 0.22 && bb.max[1] < 0.3, `boot height ${bb.min[1]}..${bb.max[1]}`);
  assert.ok(Math.abs(bb.min[0] + bb.max[0]) < 0.005 && bb.max[0] > 0.14, "paired boots straddle origin");
  assert.ok(bb.max[2] > 0.18 && bb.min[2] < -0.08, "boot toe and heel");
  const wide = boots({ spacing: 0.26, resolution: 16 });
  assert.ok(bounds(wide[0].geometry).max[0] > bb.max[0] + 0.02, "spacing widens stance");
  assert.throws(() => boots({ shaftHeight: 0.05 }), /shaftHeight/);
  assert.throws(() => boots({ resolution: 4 }), /resolution/);
});

// ---------------------------------------------------------------------------
// Phase 2.5: dynamic pose (FK/IK), grounded soles, frames, face parts
// ---------------------------------------------------------------------------

const POSE_TEST: HumanoidPose = {
  torso: [0.14, 0.20, 0],
  head: [0.02, -0.16, 0.02],
  hipL: [-0.36, 0, -0.09], kneeL: [0.40, 0, 0], ankleL: [-0.04, -0.16, 0],
  hipR: [0.18, 0, 0.12], kneeR: [0.38, 0, 0], ankleR: [-0.28, 0.24, 0],
  handR: { wrist: [0.17, 1.10, 0.10], pole: [0.55, -0.35, -0.45] },
  handL: { wrist: [-0.11, 1.00, 0.30], pole: [-0.65, -0.35, -0.2] },
};
const SOLE_PTS: Vec3[] = [[-0.05, 0, -0.09], [0.05, 0, -0.09], [-0.05, 0, 0.2], [0.05, 0, 0.2], [0, 0, 0.215], [0, 0, -0.1]];

test("humanoid FK/IK pose keeps bone lengths, grounds both soles and fills frames", () => {
  const rest = humanoidLandmarks();
  assert.equal(rest.posed, false);
  const restLen = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const armLen = restLen(rest.shoulderR, rest.elbowR), foreLen = restLen(rest.elbowR, rest.wristR);
  const thighLen = restLen(rest.hipR, rest.kneeR), shinLen = restLen(rest.kneeR, rest.ankleR);

  const lm = humanoidLandmarks({ pose: POSE_TEST });
  assert.equal(lm.posed, true);
  // Bone lengths are rigid through FK/IK.
  for (const [a, b, want, label] of [
    [lm.shoulderR, lm.elbowR, armLen, "upper arm R"], [lm.elbowR, lm.wristR, foreLen, "forearm R"],
    [lm.shoulderL, lm.elbowL, armLen, "upper arm L"], [lm.elbowL, lm.wristL, foreLen, "forearm L"],
    [lm.hipR, lm.kneeR, thighLen, "thigh R"], [lm.kneeR, lm.ankleR, shinLen, "shin R"],
    [lm.hipL, lm.kneeL, thighLen, "thigh L"], [lm.kneeL, lm.ankleL, shinLen, "shin L"],
  ] as const) {
    assert.ok(Math.abs(restLen(a, b) - want) < 1e-9, `${label} length preserved`);
  }
  // IK wrists hit the targets (shifted by the grounding offset).
  const shiftY = lm.pelvis[1] - 0.965;
  assert.ok(Math.abs(lm.wristR[0] - 0.17) < 1e-9 && Math.abs(lm.wristR[1] - (1.10 + shiftY)) < 1e-9 && Math.abs(lm.wristR[2] - 0.10) < 1e-9, "handR IK reaches target");
  assert.ok(Math.abs(lm.wristL[0] + 0.11) < 1e-9 && Math.abs(lm.wristL[1] - (1.00 + shiftY)) < 1e-9 && Math.abs(lm.wristL[2] - 0.30) < 1e-9, "handL IK reaches target");
  assert.ok(Math.hypot(lm.elbowR[0] - lm.shoulderR[0], lm.elbowR[1] - lm.shoulderR[1], lm.elbowR[2] - lm.shoulderR[2]) > 0.1, "elbow bends");
  // Posed torso leans forward and twists.
  assert.ok(lm.chest[2] > rest.chest[2] + 0.03, "torso leans forward");
  assert.ok(lm.shoulderL[2] > lm.shoulderR[2] + 0.05, `torso twists (left shoulder leads: ${lm.shoulderL[2]} vs ${lm.shoulderR[2]})`);
  assert.ok(lm.shoulderR[1] < rest.shoulderR[1] - 0.02, "lean drops the shoulders");
  assert.ok(lm.head[1] > lm.chest[1] + 0.3 && lm.head[2] > lm.chest[2] + 0.02, "head rides forward and above the leaned chest");

  // Grounding: the lowest sole contact point of both feet touches y = 0, front foot flat, rear heel up.
  const ys = lm.frames;
  const footYs = (f: typeof ys.footR) => SOLE_PTS.map((p) => applyPoseFrame(f, p)[1]);
  const rYs = footYs(ys.footR), lYs = footYs(ys.footL);
  assert.ok(Math.abs(Math.min(...rYs, ...lYs)) < 1e-9, "a sole touches the ground");
  assert.ok(Math.abs(Math.min(...lYs)) < 0.001, `left foot planted (${Math.min(...lYs)})`);
  assert.ok(Math.max(...lYs) - Math.min(...lYs) < 0.02, "left sole flat");
  assert.ok(Math.abs(Math.min(...rYs)) < 0.002 && rYs[0] - Math.min(...rYs) > 0.04, `right foot on the ball with heel raised (${rYs[0]})`);
  assert.ok(lm.ankleL[2] > lm.ankleR[2] + 0.2, "left foot leads, right foot trails");

  // Frames map canonical points to posed landmarks.
  const near = (a: Vec3, b: Vec3, eps: number, label: string) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps, label);
  near(applyPoseFrame(ys.torso, [0, 1.34, 0.005]), lm.chest, 1e-9, "torso frame maps chest");
  near(applyPoseFrame(ys.head, [0, 1.705, 0.006]), lm.head, 1e-9, "head frame maps head centre");
  near(ys.handR.pos, lm.wristR, 1e-9, "handR frame sits at the wrist");
  assert.ok(ys.kneeR.pos[2] > lm.kneeR[2] + 0.04, "knee frame sits in front of the knee");
  assert.ok(ys.footR.pos[1] < lm.ankleR[1] - 0.02, "foot frame sits below the ankle");

  // Root offsets translate the whole rig.
  const rootLm = humanoidLandmarks({ pose: { root: [0.3, 0.2, -0.1] } });
  near(rootLm.pelvis, [0.3, 1.165, -0.1], 1e-9, "root xyz translates and y raises the rig by 0.2");

  // Basis helper: identity and a 90 degree Z rotation.
  const idQ = quatFromBasis([1, 0, 0], [0, 1, 0], [0, 0, 1]);
  near(applyPoseFrame({ pos: [0, 0, 0], quat: idQ }, [0.2, -0.3, 0.4]), [0.2, -0.3, 0.4], 1e-9, "identity basis quat");
  const zQ = quatFromBasis([0, 1, 0], [-1, 0, 0], [0, 0, 1]);
  near(applyPoseFrame({ pos: [0, 0, 0], quat: zQ }, [1, 0, 0]), [0, 1, 0], 1e-9, "basis quat maps +X to +Y");

  assert.throws(() => humanoidLandmarks({ pose: { torso: [0, 0] as any } }), /torso/);
  assert.throws(() => humanoidLandmarks({ pose: { handR: { wrist: [NaN, 0, 0] } } }), /handR\.wrist/);
  assert.throws(() => humanoidLandmarks({ pose: { head: [0, 0, Infinity] } }), /head/);
  assert.throws(() => humanoidLandmarks({ pose: [] as any }), /pose/);
});

test("humanoidBase sculpts posed bodies, face parts (pupils/brows/hair), optional beard and skeleton masks", () => {
  const opts = { resolution: 12, headResolution: 20, handResolution: 8, footResolution: 8 };
  const rest = humanoidBase(opts);
  for (const [label, g] of [
    ["head", rest.head], ["body", rest.body], ["hands", rest.hands], ["feet", rest.feet],
    ["eyes", rest.eyes], ["irises", rest.irises], ["pupils", rest.pupils], ["brows", rest.brows], ["hair", rest.hair],
  ] as const) assertValidGeometry(g, `rest.${label}`);
  assert.equal(rest.beard, undefined, "beard is opt-in");
  const hb = bounds(rest.head), hrb = bounds(rest.hair), brb = bounds(rest.brows);
  const eb = bounds(rest.eyes), ib = bounds(rest.irises), pb = bounds(rest.pupils);
  assert.ok(hrb.min[1] > 1.63 && hrb.max[1] > hb.max[1] - 0.01, `hair cap covers the crown (${hrb.min[1]}..${hrb.max[1]})`);
  assert.ok(hrb.min[2] < -0.08, "hair wraps the back of the head");
  assert.ok(brb.min[0] < -0.03 && brb.max[0] > 0.03 && brb.min[1] > 1.70 && brb.max[1] < 1.74, "brows sit above the eyes");
  assert.ok(brb.max[2] > hb.max[2] - 0.02, "brows sit proud of the face surface");
  assert.ok(eb.min[0] < -0.04 && eb.max[0] > 0.04 && eb.min[1] > 1.66 && eb.max[1] < 1.74, "eyes in the sockets");
  assert.ok(pb.max[2] > ib.max[2] && ib.max[2] > eb.max[2], "pupils sit in front of irises in front of the sclera");
  // Rest frames are identity-ish for the posed landmarks helpers.
  assert.ok(Math.hypot(rest.landmarks.chest[0], rest.landmarks.chest[1] - 1.34, rest.landmarks.chest[2] - 0.005) < 1e-9, "rest chest");
  const f0 = applyPoseFrame(rest.landmarks.frames.footR, [0, 0, 0]);
  assert.ok(Math.abs(f0[1]) < 1e-6, "rest boot frame on the ground");

  const bearded = humanoidBase({ ...opts, beard: true });
  assert.ok(bearded.beard, "beard built on request");
  assertValidGeometry(bearded.beard!, "beard");
  const bdb = bounds(bearded.beard!);
  assert.ok(bdb.min[1] > 1.58 && bdb.max[1] < 1.72 && bdb.min[2] > 0.0 && bdb.max[2] > 0.08, `beard shell hugs the jaw (${bdb.min}..${bdb.max})`);

  const posed = humanoidBase({ ...opts, pose: POSE_TEST });
  assert.equal(posed.landmarks.posed, true);
  for (const [label, g] of [["body", posed.body], ["head", posed.head], ["hands", posed.hands], ["hair", posed.hair], ["brows", posed.brows], ["pupils", posed.pupils]] as const) {
    assertValidGeometry(g, `posed.${label}`);
  }
  const pbdy = bounds(posed.body);
  assert.ok(pbdy.min[1] >= -0.01 && pbdy.max[1] < 1.68, `posed body on the ground (${pbdy.min[1]}..${pbdy.max[1]})`);
  assert.ok(Math.abs(pbdy.min[0] + pbdy.max[0]) > 0.05, "posed body is no longer X-symmetric");
  const phb = bounds(posed.head);
  const restHb = bounds(rest.head);
  assert.ok(phb.max[2] > restHb.max[2] + 0.02, "posed head moves forward with the lean");
  const phair = bounds(posed.hair);
  assert.ok(phair.min[0] < 0 && phair.max[0] > 0 && phair.max[1] > 1.75, "posed hair follows the head frame");

  // Skeleton mask follows the pose.
  const lm = rest.landmarks;
  const full = bodyRegionMask(lm);
  assert.equal(full(lm.chest), true, "torso included");
  assert.equal(full(lm.head), false, "head excluded");
  assert.equal(full([2, 2, 2]), false, "far point excluded");
  const legsOnly = bodyRegionMask(lm, { torso: false, sleeves: false, legs: 0.95 });
  assert.equal(legsOnly(lm.chest), false, "torso removed");
  assert.equal(legsOnly([(lm.hipR[0] + lm.kneeR[0]) / 2, (lm.hipR[1] + lm.kneeR[1]) / 2, lm.hipR[2] + 0.05]), true, "thigh included");
  assert.equal(legsOnly(lm.wristR), false, "wrists removed");
  const maskPosed = bodyRegionMask(posed.landmarks, { torsoHem: 0.1, sleeves: 0.88 });
  assert.equal(maskPosed(posed.landmarks.chest), true, "posed chest masked in");
  const midBicep = applyPoseFrame(posed.landmarks.frames.torso, [0, 1.34, 0.005]);
  assert.equal(maskPosed(midBicep), true, "posed torso point masked in");

  assert.throws(() => humanoidBase({ ...opts, hairResolution: 2 }), /hairResolution/);
});

test("singleBoot builds one ankle-local boot, mirrored x and grounded", () => {
  const one = singleBoot({ resolution: 16 });
  assertPieceSet(one, "singleBoot", 5);
  const b = bounds(mergeGeometries(one.map((p) => p.geometry)));
  assert.ok(Math.abs(b.min[0] + b.max[0]) < 0.005 && b.max[0] > 0.05, "boot centred on the ankle");
  assert.ok(b.min[1] > -0.01 && b.max[1] > 0.22 && b.max[1] < 0.3, `boot grounded (${b.min[1]}..${b.max[1]})`);
  assert.ok(b.max[2] > 0.18 && b.min[2] < -0.08, "toe forward, heel back");
  const pair = boots({ spacing: 0.2, resolution: 16 });
  assert.equal(triCount(mergeGeometries(pair.map((p) => p.geometry))), 2 * triCount(mergeGeometries(one.map((p) => p.geometry))), "pair is two single boots");
  assert.throws(() => singleBoot({ shaftHeight: 0.05 }), /shaftHeight/);
  assert.throws(() => singleBoot({ resolution: 4 }), /resolution/);
});

// ---------------------------------------------------------------------------
// End-to-end recipe: full gear mannequin compiles, validates and renders
// ---------------------------------------------------------------------------

test("character kit mannequin compiles within budget, validates GLB and renders", () => {
  const spec = evaluateRecipeSource(KIT_RECIPE, "character_kit_probe.ts");
  const asset = compileAsset(spec);
  assert.ok(asset.parts.length >= 55 && asset.parts.length <= 200, `parts ${asset.parts.length}`);
  assert.ok(asset.materials.length >= 8, `materials ${asset.materials.length}`);
  let tris = 0;
  for (const p of asset.parts) {
    assertValidGeometry(p.geometry, `recipe.${p.name}`);
    tris += triCount(p.geometry);
  }
  assert.ok(tris > 60000 && tris < (asset.budget.triangles ?? 0), `recipe triangles ${tris}`);

  const built = buildGlb(asset);
  const validation = validateGlbStructure(built.glb);
  assert.deepEqual(validation.errors, [], "GLB structure valid");
  const checks = runChecks(asset, built.glb);
  const failed = checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.detail}`);
  assert.deepEqual(failed, [], "all checks pass");
  const ids = checks.map((c) => c.id);
  for (const id of ["geometry", "bounds", "triangle-budget", "byte-budget", "part-budget", "glb-structure"]) {
    assert.ok(ids.includes(id), `check ${id} present`);
  }

  // Scene preparation and tiny beauty + clay renders produce structured pixels.
  const scene = prepareScene(asset);
  const opts = {
    width: 160, height: 200, ssaa: 1, azimuth: -35, elevation: 15, fov: 30, fill: 0.92,
    ground: false, shadow: false, ssao: false, lighting: "studio" as const,
  };
  const beauty = renderViewPrepared(scene, { ...opts, mode: "beauty" });
  const clay = renderViewPrepared(scene, { ...opts, mode: "clay" });
  assert.equal(beauty.width, 160);
  assert.equal(beauty.rgba.length, 160 * 200 * 4);
  assert.equal(clay.rgba.length, 160 * 200 * 4);
  const stats = (rgba: Uint8Array) => {
    let nonBg = 0, sum = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
      sum += l;
      if (l > 45) nonBg++;
    }
    return { mean: sum / (rgba.length / 4), nonBg };
  };
  const bs = stats(beauty.rgba), cs = stats(clay.rgba);
  assert.ok(bs.nonBg > 2500, `beauty render shows the character (${bs.nonBg} lit px)`);
  assert.ok(cs.nonBg > 2500, `clay render shows the character (${cs.nonBg} lit px)`);
  assert.ok(beauty.rgba.some((v, i) => i % 4 !== 3 && v > 200), "beauty render has bright highlights");
  const greenish = (rgba: Uint8Array) => {
    let n = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      if (g > r + 8 && g > b + 8) n++;
    }
    return n;
  };
  const beautyGreen = greenish(beauty.rgba), clayGreen = greenish(clay.rgba);
  assert.ok(beautyGreen > 400, `beauty renders the green combat jacket (${beautyGreen} green px)`);
  assert.ok(clayGreen < 60 && clayGreen < beautyGreen / 4, `clay is neutral unlike the palette render (${clayGreen} vs ${beautyGreen})`);
});
