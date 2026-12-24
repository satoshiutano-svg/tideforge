// Example: brass-and-wood storm lantern (0.48 m tall). Shows lathe, torus,
// procedural textures, emissive glass and merged geometry in a compact recipe.
import {
  defineAsset, group, part, box, cylinder, cone, torus, lathe, mergeGeometries,
  type Geometry, type SceneChild,
} from "tideforge";

const RING: Array<[number, number]> = [
  [0.10, 0.0], [0.20, 0.0], [0.22, 0.03], [0.22, 0.07], [0.16, 0.11], [0.14, 0.14],
  [0, 0.14],
];

const CAGE_BARS: Geometry[] = [];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
  const g = box({ size: [0.016, 0.34, 0.016] });
  const x = Math.cos(a) * 0.155, z = Math.sin(a) * 0.155;
  const out = new Float32Array(g.positions.length);
  for (let k = 0; k < g.positions.length; k += 3) {
    out[k] = g.positions[k] + x;
    out[k + 1] = g.positions[k + 1];
    out[k + 2] = g.positions[k + 2] + z;
  }
  CAGE_BARS.push({ positions: out, normals: g.normals, indices: g.indices });
}

const cage = mergeGeometries(CAGE_BARS);

export default defineAsset({
  name: "lantern",
  title: "Storm Lantern",
  description: "Brass storm lantern with wooden base, four-bar cage and warm emissive glass.",
  units: "meters",
  background: "#14110d",
  palette: {
    oak: { color: "#5a341c", roughness: 0.82, metallic: 0.04, texture: "wood" },
    brass: { color: "#c39545", roughness: 0.3, metallic: 0.92, texture: "metal" },
    iron: { color: "#2c3036", roughness: 0.5, metallic: 0.85, texture: "metal" },
    flameGlass: {
      color: "#ffd58a", roughness: 0.12, metallic: 0, emissive: "#ff9d2e", emissiveStrength: 0.9, alpha: 0.62,
    },
    wick: { color: "#1c1511", roughness: 0.95, metallic: 0 },
  },
  budget: { triangles: 6000, bytes: 250_000, parts: 40, maxDimension: 2 },
  // Named camera presets: exported as glTF cameras and rendered by `tideforge view --camera <name>`.
  views: {
    hero: { eye: [0.95, 0.8, 1.25], target: [0, 0.36, 0], fov: 30 },
    closeup: { eye: [0.62, 0.64, 0.72], target: [0, 0.47, 0], fov: 32 },
    low: { eye: [1.05, 0.16, 0.82], target: [0, 0.3, 0], fov: 32 },
  },
  build: () => {
    const topRing = torus({ radius: 0.19, tube: 0.018, radialSegments: 8, tubularSegments: 28 });
    const children: SceneChild[] = [
      part("wood_base", lathe({ profile: RING, segments: 24 }), "oak"),
      part("brass_foot", cylinder({ radius: 0.225, height: 0.025, segments: 24 }), "brass", { pos: [0, 0.012, 0] }),
      part("glass_chimney", cylinder({ radius: 0.16, height: 0.32, segments: 24, cap: false }), "flameGlass", {
        pos: [0, 0.31, 0],
      }),
      part("wick", cylinder({ radius: 0.028, height: 0.16, segments: 10 }), "wick", { pos: [0, 0.22, 0] }),
      part("flame", cone({ radius: 0.075, height: 0.2, segments: 12 }), "flameGlass", { pos: [0, 0.26, 0] }),
      part("cage", cage, "iron", { pos: [0, 0.31, 0] }),
      part("top_ring", topRing, "brass", { pos: [0, 0.47, 0] }),
      part("cap", cone({ radius: 0.24, height: 0.13, segments: 24 }), "brass", { pos: [0, 0.565, 0] }),
      part("vent", cylinder({ radius: 0.06, height: 0.05, segments: 16 }), "iron", { pos: [0, 0.655, 0] }),
      part("handle", torus({ radius: 0.13, tube: 0.014, radialSegments: 8, tubularSegments: 28, arc: Math.PI }), "brass", {
        pos: [0, 0.68, 0],
        rot: [0, 0, 0],
      }),
    ];
    return [group("lantern_body", children)];
  },
});
