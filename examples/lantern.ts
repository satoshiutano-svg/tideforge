// Example: brass-and-iron storm lantern (0.58 m tall). Pure-code hero prop:
// turned fount with filler cap, burner collar, glowing glass globe, wire guard
// cage, louvered vent hood, bail handle with leather grip and procedural PBR maps.
import {
  defineAsset, group, part, box, cylinder, sphere, torus, lathe, tube, mergeGeometries,
  type Geometry, type SceneChild, type Vec3,
} from "tideforge";

type P2 = [number, number];

function shifted(g: Geometry, dx: number, dy: number, dz: number): Geometry {
  const p = new Float32Array(g.positions);
  for (let i = 0; i < p.length; i += 3) {
    p[i] += dx;
    p[i + 1] += dy;
    p[i + 2] += dz;
  }
  return { ...g, positions: p };
}

// --- Fount / base: turned foot ring, brass tank with rolled ribs ----------------
const FOOT: P2[] = [
  [0.146, 0.0], [0.15, 0.006], [0.152, 0.017], [0.146, 0.028], [0.132, 0.034],
];
const FOUNT: P2[] = [
  [0.132, 0.032], [0.142, 0.046], [0.146, 0.068], [0.142, 0.092], [0.128, 0.115],
  [0.106, 0.132], [0.082, 0.142], [0.076, 0.15],
];
const FOOT_RING = torus({ radius: 0.148, tube: 0.005, radialSegments: 8, tubularSegments: 48 });
const TANK_RIBS = mergeGeometries([
  shifted(torus({ radius: 0.145, tube: 0.0045, radialSegments: 8, tubularSegments: 48 }), 0, 0.068, 0),
  shifted(torus({ radius: 0.131, tube: 0.004, radialSegments: 8, tubularSegments: 48 }), 0, 0.112, 0),
  shifted(torus({ radius: 0.084, tube: 0.0035, radialSegments: 8, tubularSegments: 36 }), 0, 0.146, 0),
]);

// --- Burner collar -----------------------------------------------------------------
const COLLAR: P2[] = [
  [0.076, 0.148], [0.086, 0.153], [0.088, 0.16], [0.08, 0.166], [0.072, 0.172],
  [0.074, 0.178], [0.09, 0.186], [0.094, 0.194], [0.088, 0.201], [0.076, 0.203],
];

// --- Glass globe: bulged chimney with rolled edges ---------------------------------
const GLOBE: P2[] = [
  [0.054, 0.193], [0.058, 0.201], [0.072, 0.213], [0.086, 0.233], [0.094, 0.26],
  [0.094, 0.283], [0.086, 0.306], [0.07, 0.326], [0.056, 0.338], [0.054, 0.346],
];

// --- Wire guard cage: 8 bowed guard wires + 3 hoops ---------------------------------
const GUARD_PATH: P2[] = [
  [0.079, 0.185], [0.088, 0.205], [0.1, 0.228], [0.106, 0.255], [0.106, 0.282],
  [0.099, 0.305], [0.087, 0.324], [0.072, 0.34], [0.062, 0.352],
];
const guardWires: Geometry[] = [];
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const pts: Vec3[] = GUARD_PATH.map(([r, y]) => [Math.cos(a) * r, y, Math.sin(a) * r]);
  guardWires.push(tube({ points: pts, radius: 0.0034, radialSegments: 6, caps: true }));
}
guardWires.push(torus({ radius: 0.102, tube: 0.0042, radialSegments: 6, tubularSegments: 48 }));
guardWires[guardWires.length - 1] = shifted(guardWires[guardWires.length - 1], 0, 0.232, 0);
const midHoop = shifted(torus({ radius: 0.107, tube: 0.0042, radialSegments: 6, tubularSegments: 48 }), 0, 0.278, 0);
const upperHoop = shifted(torus({ radius: 0.092, tube: 0.0038, radialSegments: 6, tubularSegments: 48 }), 0, 0.322, 0);
const guard = mergeGeometries([...guardWires, midHoop, upperHoop]);

// --- Vent hood: gallery ring, slotted vent drum, shallow roof, crown + finial ---------
const GALLERY: P2[] = [
  [0.058, 0.34], [0.086, 0.34], [0.094, 0.347], [0.094, 0.357], [0.088, 0.365], [0.062, 0.365],
];
const HOOD_ROOF: P2[] = [
  [0.1, 0.399], [0.108, 0.405], [0.108, 0.412], [0.098, 0.419], [0.08, 0.438],
  [0.058, 0.454], [0.036, 0.464],
];
const CROWN: P2[] = [
  [0.036, 0.461], [0.043, 0.468], [0.044, 0.477], [0.036, 0.486], [0.026, 0.492], [0.012, 0.496],
];
const VENT_DRUM = cylinder({ radius: 0.096, height: 0.038, segments: 36 });
const hoodBands = mergeGeometries([
  shifted(torus({ radius: 0.097, tube: 0.0038, radialSegments: 6, tubularSegments: 48 }), 0, 0.368, 0),
  shifted(torus({ radius: 0.0975, tube: 0.0038, radialSegments: 6, tubularSegments: 48 }), 0, 0.396, 0),
]);

const slotGeoms: Geometry[] = [];
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2;
  const g = box({ size: [0.026, 0.019, 0.009] });
  // Place on the drum surface with local +Z pointing outward.
  const p = new Float32Array(g.positions);
  const nr = new Float32Array(g.normals);
  const c = Math.cos(a), s = Math.sin(a);
  const r = 0.0945;
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k], z = p[k + 2];
    // Rotate around Y by a, then translate to (sin(a)*r, 0.382, cos(a)*r).
    p[k] = x * c + z * s + s * r;
    p[k + 1] = p[k + 1] + 0.382;
    p[k + 2] = -x * s + z * c + c * r;
    const nx = nr[k], nz = nr[k + 2];
    nr[k] = nx * c + nz * s;
    nr[k + 2] = -nx * s + nz * c;
  }
  slotGeoms.push({ ...g, positions: p, normals: nr });
}
const ventSlots = mergeGeometries(slotGeoms);

// --- Gallery rivets around the hood base --------------------------------------------
const rivetGeoms: Geometry[] = [];
for (let i = 0; i < 10; i++) {
  const a = (i / 10) * Math.PI * 2 + Math.PI / 10;
  rivetGeoms.push(shifted(sphere({ radius: 0.0042, widthSegments: 8, heightSegments: 6 }), Math.sin(a) * 0.094, 0.352, Math.cos(a) * 0.094));
}
const rivets = mergeGeometries(rivetGeoms);

// --- Bail handle: pivoting wire arc, leather grip and brass ferrules -----------------
const handlePoints: Vec3[] = [];
for (let i = 0; i <= 30; i++) {
  const t = (i / 30) * Math.PI;
  handlePoints.push([-Math.cos(t) * 0.118, 0.385 + Math.sin(t) * 0.19, 0]);
}
const bail = tube({ points: handlePoints, radius: 0.0055, radialSegments: 8, caps: true });
const grip = cylinder({ radius: 0.0155, height: 0.105, segments: 20 });
const ferrules = mergeGeometries([
  (() => { const t = torus({ radius: 0.0165, tube: 0.0032, radialSegments: 8, tubularSegments: 24 }); return t; })(),
]);

// --- Filler cap + valve wheel --------------------------------------------------------
const fillerNeck = cylinder({ radius: 0.028, height: 0.03, segments: 24 });
const fillerCap = cylinder({ radius: 0.033, height: 0.016, segments: 28 });
const fillerRing = torus({ radius: 0.03, tube: 0.0045, radialSegments: 8, tubularSegments: 28 });
const valveWheel = torus({ radius: 0.0145, tube: 0.0038, radialSegments: 8, tubularSegments: 24 });
const valveStem = cylinder({ radius: 0.0055, height: 0.024, segments: 12 });

export default defineAsset({
  name: "lantern",
  title: "Storm Lantern",
  description: "Brass-and-iron storm lantern with turned fount, wire guard cage, louvered vent hood, glowing globe and leather-wrapped bail handle.",
  units: "meters",
  background: "#120f0c",
  palette: {
    brass: {
      color: "#a97c3a", roughness: 0.34, metallic: 0.93,
      maps: { albedo: "metal", normal: "metal", orm: "metal" }, mapSize: 256,
    },
    steel: {
      color: "#25282c", roughness: 0.46, metallic: 0.86,
      maps: { albedo: "metal", normal: "metal", orm: "metal" }, mapSize: 256,
    },
    blackIron: {
      color: "#141619", roughness: 0.52, metallic: 0.78, maps: { normal: "metal", orm: "metal" }, mapSize: 256,
    },
    leather: {
      color: "#54311b", roughness: 0.58, metallic: 0.02,
      maps: { albedo: "leather", normal: "leather", orm: "leather" }, mapSize: 256,
    },
    slot: { color: "#030405", roughness: 0.95, metallic: 0 },
    glassGlow: {
      color: "#ffb45c", roughness: 0.12, metallic: 0, emissive: "#ff6e18", emissiveStrength: 0.95,
      alpha: 0.4, doubleSided: true,
    },
  },
  budget: { triangles: 40000, bytes: 1_000_000, parts: 60, maxDimension: 2, textureCount: 10, textureBytes: 900000 },
  views: {
    hero: { eye: [0.92, 0.74, 1.15], target: [0, 0.34, 0], fov: 32 },
    closeup: { eye: [0.56, 0.54, 0.68], target: [0, 0.4, 0], fov: 32 },
    low: { eye: [1.02, 0.16, 0.84], target: [0, 0.3, 0], fov: 32 },
  },
  build: () => {
    const children: SceneChild[] = [
      part("foot", lathe({ profile: FOOT, segments: 48 }), "steel"),
      part("foot_bead", FOOT_RING, "brass", { pos: [0, 0.016, 0] }),
      part("fount", lathe({ profile: FOUNT, segments: 48 }), "brass"),
      part("tank_ribs", TANK_RIBS, "steel"),
      part("filler_neck", fillerNeck, "steel", { pos: [0.147, 0.086, 0], rot: [0, 0, Math.PI / 2] }),
      part("filler_cap", fillerCap, "brass", { pos: [0.166, 0.086, 0], rot: [0, 0, Math.PI / 2] }),
      part("filler_ring", fillerRing, "steel", { pos: [0.162, 0.086, 0], rot: [0, 0, Math.PI / 2] }),
      part("collar", lathe({ profile: COLLAR, segments: 40 }), "steel"),
      part("valve_wheel", valveWheel, "brass", { pos: [0, 0.18, 0.088], rot: [Math.PI / 2, 0, 0] }),
      part("valve_stem", valveStem, "steel", { pos: [0, 0.18, 0.082], rot: [Math.PI / 2, 0, 0] }),
      part("globe", lathe({ profile: GLOBE, segments: 48 }), "glassGlow"),
      part("cage", guard, "blackIron"),
      part("cage_lower_ring", torus({ radius: 0.084, tube: 0.006, radialSegments: 8, tubularSegments: 48 }), "brass", { pos: [0, 0.19, 0] }),
      part("cage_upper_ring", torus({ radius: 0.065, tube: 0.005, radialSegments: 8, tubularSegments: 40 }), "brass", { pos: [0, 0.35, 0] }),
      part("gallery", lathe({ profile: GALLERY, segments: 48 }), "steel"),
      part("rivets", rivets, "brass"),
      part("vent_drum", VENT_DRUM, "steel", { pos: [0, 0.382, 0] }),
      part("vent_slots", ventSlots, "slot"),
      part("hood_bands", hoodBands, "brass"),
      part("hood_roof", lathe({ profile: HOOD_ROOF, segments: 48 }), "steel"),
      part("crown", lathe({ profile: CROWN, segments: 36 }), "brass"),
      part("finial", sphere({ radius: 0.013, widthSegments: 16, heightSegments: 10 }), "brass", { pos: [0, 0.503, 0] }),
      part("bail_pivot_l", cylinder({ radius: 0.024, height: 0.022, segments: 20 }), "brass", { pos: [-0.105, 0.385, 0], rot: [0, 0, Math.PI / 2] }),
      part("bail_pivot_r", cylinder({ radius: 0.024, height: 0.022, segments: 20 }), "brass", { pos: [0.105, 0.385, 0], rot: [0, 0, Math.PI / 2] }),
      part("bail_bolt_l", cylinder({ radius: 0.01, height: 0.014, segments: 12 }), "steel", { pos: [-0.119, 0.385, 0], rot: [0, 0, Math.PI / 2] }),
      part("bail_bolt_r", cylinder({ radius: 0.01, height: 0.014, segments: 12 }), "steel", { pos: [0.119, 0.385, 0], rot: [0, 0, Math.PI / 2] }),
      part("bail", bail, "steel"),
      part("grip", grip, "leather", { pos: [0, 0.575, 0], rot: [0, 0, Math.PI / 2] }),
      part("grip_end_l", sphere({ radius: 0.015, widthSegments: 16, heightSegments: 10 }), "brass", { pos: [-0.059, 0.575, 0] }),
      part("grip_end_r", sphere({ radius: 0.015, widthSegments: 16, heightSegments: 10 }), "brass", { pos: [0.059, 0.575, 0] }),
      part("ferrule_l", ferrules, "brass", { pos: [-0.051, 0.575, 0], rot: [0, 0, Math.PI / 2] }),
      part("ferrule_r", ferrules, "brass", { pos: [0.051, 0.575, 0], rot: [0, 0, Math.PI / 2] }),
    ];
    return [group("lantern_body", children)];
  },
});
