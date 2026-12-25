// Example: Phase 2 gear mannequin — SDF-sculpted humanoid base wearing a
// folded combat jacket, camo trousers, collar, plate-carrier vest with mag
// pouches, battle belt, ballistic helmet, assault pack, knee pads, combat
// boots and gloves, with a carbine displayed alongside. Pure code.
import {
  defineAsset, group, part, sphere, mergeGeometries, transformGeometry, materialPreset,
  humanoidBase, garmentShell, clothPanel, collar, zipper,
  tacticalVest, tacticalBelt, helmet, backpack, rifle, kneePad, boots,
  type Geometry, type KitPiece, type SceneChild, type Vec3,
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

function kitParts(prefix: string, pieces: KitPiece[], pos?: Vec3, rot?: Vec3): SceneChild[] {
  return pieces.map((p) => part(`${prefix}_${p.name}`, p.geometry, matFor(p.material), { pos, rot }));
}

export default defineAsset({
  name: "gear_mannequin",
  title: "Modern Infantry Gear Mannequin",
  description: "Full-body SDF mannequin in a folded combat jacket and trousers with plate-carrier vest, mag pouches, helmet, assault pack, knee pads, boots, gloves and a suppressed carbine.",
  units: "meters",
  background: "#14171b",
  palette: {
    skin: materialPreset("skin"),
    eye: { color: "#17130f", roughness: 0.22, metallic: 0 },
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
  budget: { triangles: 160000, bytes: 8_500_000, parts: 200, maxDimension: 3, textureCount: 24, textureBytes: 2_500_000 },
  views: {
    hero: { eye: [1.55, 1.18, 3.5], target: [0.14, 0.9, 0.02], fov: 32 },
    bust: { eye: [0.78, 1.62, 1.72], target: [0.02, 1.43, 0.02], fov: 32 },
    back: { eye: [1.3, 1.3, -2.65], target: [0.08, 1.0, 0], fov: 32 },
    legs: { eye: [0.82, 0.56, 1.62], target: [0.02, 0.42, 0.02], fov: 32 },
  },
  build: () => {
    const base = humanoidBase({ resolution: 88, headResolution: 38, handResolution: 26, footResolution: 26 });
    const lm = base.landmarks;
    const eyes = mergeGeometries([
      transformGeometry(sphere({ radius: 0.0105, widthSegments: 14, heightSegments: 10 }), { pos: [lm.head[0] + 0.032, lm.head[1] - 0.002, lm.head[2] + 0.082] }),
      transformGeometry(sphere({ radius: 0.0105, widthSegments: 14, heightSegments: 10 }), { pos: [lm.head[0] - 0.032, lm.head[1] - 0.002, lm.head[2] + 0.082] }),
    ]);

    // --- Outfit: folded jacket, trousers, cargo pockets, stand collar -------------
    const jacket = garmentShell(base.body, {
      offset: 0.016, thickness: 0.006,
      keep: (p) => p[1] > 0.955 && p[1] < 1.552,
      folds: { amplitude: 0.0045, frequency: 17, axis: "y", seed: 5, noise: 0.22 },
    });
    const pants = garmentShell(base.body, {
      offset: 0.016, thickness: 0.005,
      keep: (p) => p[1] > 0.225 && p[1] < 0.995,
      folds: { amplitude: 0.004, frequency: 23, axis: "y", seed: 11, noise: 0.2 },
    });
    const cargo = mergeGeometries([
      transformGeometry(clothPanel({
        width: 0.105, height: 0.15, segments: [8, 8], taper: 0.94, curveRadius: 0.12, drape: 0.004,
        folds: { amplitude: 0.0018, frequency: 44, axis: "y", seed: 7 }, thickness: 0.004, origin: "center",
      }), { pos: [0.204, 0.7, 0.014], rot: [0, Math.PI / 2, 0.05] }),
      transformGeometry(clothPanel({
        width: 0.105, height: 0.15, segments: [8, 8], taper: 0.94, curveRadius: 0.12, drape: 0.004,
        folds: { amplitude: 0.0018, frequency: 44, axis: "y", seed: 8 }, thickness: 0.004, origin: "center",
      }), { pos: [-0.204, 0.7, 0.014], rot: [0, -Math.PI / 2, -0.05] }),
    ]);
    const collarGeom = collar({
      center: [0, 1.49, -0.004], rx: 0.086, rz: 0.086, height: 0.065, flare: 1.34, gap: 0.5, thickness: 0.006,
    });
    const jacketZip = zipper(
      [[0, 0.975, 0.148], [0, 1.06, 0.15], [0, 1.14, 0.146], [0, 1.24, 0.152], [0, 1.36, 0.162], [0, 1.46, 0.158], [0, 1.505, 0.12]],
      { tapeWidth: 0.019, tapeThickness: 0.0022, toothSpacing: 0.006, up: [0, 0, 1] },
    );

    // --- Gear ---------------------------------------------------------------------
    const gloves = garmentShell(base.hands, { offset: 0.0035, thickness: 0.002 });
    const vestPieces = tacticalVest({
      topY: 0.125, plateWidth: 0.27, plateLength: 0.33, frontZ: 0.168, backZ: 0.185,
      magPouches: 3, molleRows: 4, waistRx: 0.174, waistRz: 0.136, strapLift: 0.022,
    });
    const beltPieces = tacticalBelt({ rx: 0.2, rz: 0.148, height: 0.055, thickness: 0.008 });
    const helmetPieces = helmet({ radii: [0.112, 0.108, 0.135], resolution: 32 });
    const packPieces = backpack({ width: 0.29, height: 0.42, depth: 0.16, molleRows: 3 });
    const padPieces = kneePad({ radii: [0.09, 0.105, 0.07], resolution: 26 });
    const bootPieces = boots({ shaftHeight: 0.245, resolution: 28 });

    // Rifle standing on its butt pad beside the mannequin, muzzle up, slight lean.
    const riflePieces = rifle({ optic: "holo", suppressor: true, backupSights: true });
    const riflePos: Vec3 = [0.46, 0.278, 0.13];
    const rifleRot: Vec3 = [-Math.PI / 2 + 0.045, 0.0, Math.PI + 0.05];

    return [
      group("mannequin", [
        part("body", base.body, "skin"),
        part("head", base.head, "skin"),
        part("eyes", eyes, "eye"),
      ]),
      group("outfit", [
        part("jacket", jacket, "jacket"),
        part("pants", pants, "pants"),
        part("cargo_pockets", cargo, "pants"),
        part("collar", collarGeom, "jacket"),
        part("jacket_zipper", jacketZip, "metal"),
      ]),
      group("vest", kitParts("vest", vestPieces, lm.chest)),
      group("belt", kitParts("belt", beltPieces, [0, 0.978, 0])),
      group("helmet", kitParts("helmet", helmetPieces, lm.head)),
      group("backpack", kitParts("pack", packPieces, [0, 1.32, -0.205])),
      group("knee_pads", [
        ...kitParts("kneepad_r", padPieces, [lm.kneeR[0], lm.kneeR[1], 0.095]),
        ...kitParts("kneepad_l", padPieces, [lm.kneeL[0], lm.kneeL[1], 0.095]),
      ]),
      group("boots", kitParts("boots", bootPieces)),
      group("gloves", [part("glove_shell", gloves, "glove")]),
      group("rifle", kitParts("rifle", riflePieces, riflePos, rifleRot)),
    ];
  },
});
