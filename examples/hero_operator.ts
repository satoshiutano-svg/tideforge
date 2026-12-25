// Example: Phase 5 hero operator — the full Tideforge pipeline in one recipe:
// posed SDF hero + 18-bone humanoid rig with automatic skinning, baked
// helmet PBR maps (auto-unwrap → high-to-low bake), LOD chain, convex
// collision proxies and idle/aim/walk animation clips. Pure code, no assets.
import {
  defineAsset, group, part, add, sub, scale, normalize, dot, cross,
  transformGeometry, mergeGeometries, materialPreset,
  humanoidBase, humanoidLandmarks, bodyRegionMask, applyPoseFrame, quatFromBasis,
  garmentShell, garmentTube, clothPanel, zipper,
  tacticalVest, tacticalBelt, helmet, backpack, rifle, kneePad, singleBoot,
  humanoidRig, humanoidClip,
  unwrapAtlas, bakeMaps, decimateGeometry, collisionProxy,
  type Geometry, type KitPiece, type PoseFrame, type SceneChild, type Transform, type Vec3,
  type HumanoidPose,
} from "tideforge";

type Hint =
  | "skin" | "fabric" | "polymer" | "metal" | "gunmetal" | "steel"
  | "leather" | "rubber" | "glass" | "dark" | "glove";

function matFor(hint: string | undefined): string {
  switch (hint) {
    case "skin": return "skin";
    case "fabric": return "fabric";
    case "polymer": return "polymer";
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

function frameAt(frame: PoseFrame, canonPos: Vec3): Transform {
  return { pos: applyPoseFrame(frame, canonPos), quat: frame.quat };
}

// Dynamic two-handed low-ready rifle stance (same hero pose as gear_mannequin).
const POSE: HumanoidPose = {
  torso: [0.14, 0.20, 0],
  head: [0.02, -0.16, 0.02],
  hipL: [-0.36, 0, -0.09], kneeL: [0.40, 0, 0], ankleL: [-0.04, -0.16, 0],
  hipR: [0.18, 0, 0.12], kneeR: [0.38, 0, 0], ankleR: [-0.28, 0.24, 0],
  handR: { wrist: [0.17, 1.10, 0.10], pole: [0.55, -0.35, -0.45] },
  handL: { wrist: [-0.11, 1.00, 0.30], pole: [-0.65, -0.35, -0.2] },
};

// --- Rig at module load: 18 bones whose rest pose is the hero stance --------
const LM = humanoidLandmarks({ pose: POSE });
const RIG = humanoidRig(LM);

// --- Baked helmet: high-res kit → decimated low → atlas UV → PBR bake -------
const HELMET_PIECES = helmet({ radii: [0.112, 0.108, 0.135], resolution: 40, chinStrap: false });
const HELMET_HIGH = mergeGeometries(HELMET_PIECES.map((p) => p.geometry));
// Low = decimated shell only (~3.6k tris); rim/rails/mount detail bakes into its maps.
const HELMET_ATLAS = unwrapAtlas(decimateGeometry(HELMET_PIECES[0].geometry, { ratio: 0.3 }), { size: 512, padding: 4 });
const HELMET_BAKE = bakeMaps(HELMET_ATLAS.geometry, HELMET_HIGH, {
  size: 512, padding: 4, cage: 0.012, aoSamples: 6, aoDistance: 0.1,
  color: "#262b30", pattern: "metal", patternScale: 10, patternStrength: 0.18,
  roughness: 0.5, metallic: 0.28,
});

const VIEWS = {
  hero: { eye: [1.55, 1.18, 3.5], target: [0.0, 0.9, 0.02], fov: 32 },
  bust: { eye: [0.72, 1.60, 1.66], target: [-0.02, 1.40, 0.04], fov: 32 },
  back: { eye: [1.3, 1.3, -2.65], target: [0.0, 1.0, 0], fov: 32 },
  legs: { eye: [0.9, 0.62, 1.55], target: [0.02, 0.45, 0.02], fov: 32 },
};

export default defineAsset({
  name: "hero_operator",
  title: "Hero Operator",
  description: "Phase 5 hero proof: posed SDF operator with an 18-bone rig and automatic skin, baked helmet PBR maps (auto-unwrap + high-to-low bake), LOD chain, convex collision proxies and idle/aim/walk animation clips.",
  units: "meters",
  background: "#14171b",
  palette: {
    skin: materialPreset("skin", { color: "#a97e60", roughness: 0.62, maps: { normalScale: 0.4 } }),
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
    // Baked object-space maps drive albedo / normal / ORM for the helmet.
    helmet: {
      color: "#ffffff",
      roughness: 0.48,
      metallic: 0.32,
      baked: {
        size: HELMET_BAKE.size,
        albedo: HELMET_BAKE.albedo,
        normal: HELMET_BAKE.normal,
        orm: HELMET_BAKE.orm,
      },
    },
  },
  budget: { triangles: 420000, bytes: 18_000_000, parts: 260, maxDimension: 3, textureCount: 40, textureBytes: 5_000_000 },
  rig: RIG,
  animations: [
    humanoidClip("idle", { amplitude: 0.8 }),
    humanoidClip("aim", { amplitude: 0.7 }),
    humanoidClip("walk", { amplitude: 0.75 }),
  ],
  views: VIEWS,
  build: () => {
    const base = humanoidBase({
      resolution: 78, headResolution: 100, handResolution: 24, footResolution: 22,
      pose: POSE,
    });
    const lm = base.landmarks;
    const fr = lm.frames;

    // Every visible part is skinned (weights are computed per part at compile).
    const P = (name: string, geometry: Geometry, material: string, xf: Transform = {}): SceneChild =>
      part(name, geometry, material, xf, { skin: true });
    const kitParts = (prefix: string, pieces: KitPiece[], xf: Transform = {}, matOverride?: string): SceneChild[] =>
      pieces.map((p) => P(`${prefix}_${p.name}`, p.geometry, matOverride ?? matFor(p.material), xf));

    // --- Outfit -----------------------------------------------------------------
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
    const cargoR = transformGeometry(clothPanel({
      width: 0.105, height: 0.15, segments: [8, 8], taper: 0.94, curveRadius: 0.12, drape: 0.004,
      folds: { amplitude: 0.0018, frequency: 44, axis: "y", seed: 7 }, thickness: 0.004, origin: "center",
    }), { pos: [0.204, 0.7, 0.014], rot: [0, Math.PI / 2, 0.05] });
    const cargoL = transformGeometry(clothPanel({
      width: 0.105, height: 0.15, segments: [8, 8], taper: 0.94, curveRadius: 0.12, drape: 0.004,
      folds: { amplitude: 0.0018, frequency: 44, axis: "y", seed: 8 }, thickness: 0.004, origin: "center",
    }), { pos: [-0.204, 0.7, 0.014], rot: [0, -Math.PI / 2, -0.05] });
    const cargoRposed = transformGeometry(cargoR, frameAt(fr.thighR, [0, 0, 0]));
    const cargoLposed = transformGeometry(cargoL, frameAt(fr.thighL, [0, 0, 0]));
    const gaiter = transformGeometry(garmentTube({
      profile: [
        { y: 1.452, rx: 0.108, rz: 0.104 },
        { y: 1.500, rx: 0.098, rz: 0.096 },
        { y: 1.548, rx: 0.084, rz: 0.084 },
        { y: 1.574, rx: 0.073, rz: 0.075 },
      ],
      segments: 36, thickness: 0.006,
    }), frameAt(fr.torso, [0, 0, 0]));
    const jacketZip = transformGeometry(zipper(
      [[0, 0.975, 0.148], [0, 1.06, 0.15], [0, 1.14, 0.146], [0, 1.24, 0.152], [0, 1.36, 0.162], [0, 1.46, 0.158], [0, 1.505, 0.12]],
      { tapeWidth: 0.019, tapeThickness: 0.0022, toothSpacing: 0.006, up: [0, 0, 1] },
    ), frameAt(fr.torso, [0, 0, 0]));

    // --- Gear -------------------------------------------------------------------
    const gloves = garmentShell(base.hands, { offset: 0.0035, thickness: 0.002 });
    const vestPieces = tacticalVest({
      topY: 0.13, plateWidth: 0.30, plateLength: 0.335, frontZ: 0.150, backZ: 0.170,
      magPouches: 3, molleRows: 4, waistRx: 0.180, waistRz: 0.142, strapLift: 0.022,
    });
    const beltPieces = tacticalBelt({ rx: 0.2, rz: 0.148, height: 0.055, thickness: 0.008 });
    const packPieces = backpack({ width: 0.29, height: 0.42, depth: 0.16, molleRows: 3 });
    const padPieces = kneePad({ radii: [0.09, 0.105, 0.07], resolution: 24 });
    const bootPieces = singleBoot({ shaftHeight: 0.245, resolution: 26 });

    // --- Rifle: gripped by the right hand, handguard resting in the left palm ---
    const handDir = (wrist: Vec3, elbow: Vec3): Vec3 => normalize(sub(wrist, elbow));
    const palmR = add(lm.wristR, scale(handDir(lm.wristR, lm.elbowR), 0.055));
    const palmL = add(lm.wristL, scale(handDir(lm.wristL, lm.elbowL), 0.055));
    const rifleZ = normalize(sub(palmL, palmR));
    const rifleY = normalize(sub([0, 1, 0] as Vec3, scale(rifleZ, dot([0, 1, 0] as Vec3, rifleZ))));
    const rifleX = normalize(cross(rifleY, rifleZ));
    const rifleQuat = quatFromBasis(rifleX, rifleY, rifleZ);
    const gripLocal: Vec3 = [0, -0.086, -0.012];
    const gripWorld = applyPoseFrame({ pos: [0, 0, 0], quat: rifleQuat }, gripLocal);
    const riflePos = sub(palmR, gripWorld);
    const rifleXf: Transform = { pos: riflePos, quat: rifleQuat };
    const riflePieces = rifle({ optic: "holo", suppressor: true, backupSights: true });

    const beltY = 0.978 + (lm.pelvis[1] - 0.965);

    // --- LOD chain (decimated copies; GLB exports them, previews skip them) ------
    const lods: SceneChild[] = [
      P("body_lod1", decimateGeometry(base.body, { ratio: 0.5 }), "skin"),
      P("body_lod2", decimateGeometry(base.body, { ratio: 0.22 }), "skin"),
      P("jacket_lod1", decimateGeometry(jacket, { ratio: 0.45 }), "jacket"),
      P("pants_lod1", decimateGeometry(pants, { ratio: 0.45 }), "pants"),
    ];

    // --- Collision proxies (convex shapes; GLB exports them, previews skip) -----
    const collision: SceneChild[] = [
      P("col_body", collisionProxy(base.body, "capsule"), "dark"),
      P("col_torso", collisionProxy(jacket, "hull"), "dark"),
      P("col_head", collisionProxy(base.head, "sphere"), "dark"),
    ];

    return [
      group("soldier", [
        P("body", base.body, "skin"),
        P("head", base.head, "skin"),
        P("eyes", base.eyes, "eyeWhite"),
        P("irises", base.irises, "iris"),
        P("pupils", base.pupils, "pupil"),
        P("brows", base.brows, "hair"),
        P("hair", base.hair, "hair"),
        ...(base.beard ? [P("beard", base.beard, "hair")] : []),
      ]),
      group("outfit", [
        P("jacket", jacket, "jacket"),
        P("pants", pants, "pants"),
        P("cargo_pocket_r", cargoRposed, "pants"),
        P("cargo_pocket_l", cargoLposed, "pants"),
        P("jacket_zipper", jacketZip, "metal"),
        P("neck_gaiter", gaiter, "jacket"),
      ]),
      group("vest", kitParts("vest", vestPieces, frameAt(fr.torso, [0, 1.34, 0.005]))),
      group("belt", kitParts("belt", beltPieces, { pos: [0, beltY, 0] })),
      // Single baked-PBR helmet shell replaces the parametric kit.
      group("helmet", [P("helmet_shell", HELMET_ATLAS.geometry, "helmet", frameAt(fr.head, [0, 1.705, 0.006]))]),
      group("backpack", kitParts("pack", packPieces, frameAt(fr.torso, [0, 1.28, -0.212]))),
      group("knee_pads", [
        ...kitParts("kneepad_r", padPieces, frameAt(fr.kneeR, [0, 0, 0.012])),
        ...kitParts("kneepad_l", padPieces, frameAt(fr.kneeL, [0, 0, 0.012])),
      ]),
      group("boots", [
        ...kitParts("boot_r", bootPieces, { pos: fr.footR.pos, quat: fr.footR.quat }),
        ...kitParts("boot_l", bootPieces, { pos: fr.footL.pos, quat: fr.footL.quat }),
      ]),
      group("gloves", [P("glove_shell", gloves, "glove")]),
      group("rifle", kitParts("rifle", riflePieces, rifleXf)),
      group("lods", lods),
      group("collision", collision),
    ];
  },
});
