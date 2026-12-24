// Starter recipe templates for `tideforge new`. Kept in sync with the skills and tested by
// tests/agent.test.ts: every template must compile, check cleanly and pass budgets.

export const TEMPLATE_NAMES = ["prop", "furniture", "vehicle", "building", "character"] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];

const PROP = `// REFERENCE: __TITLE__ — replace this line with your reference block (see tideforge-reference skill)
// silhouette: boxy crate | size: 0.62 x 0.50 x 0.46 m | shapes: box, bands, latch | palette: oak, iron, brass | signature: iron bands, lid seam, brass latch
import { defineAsset, group, part, box, type SceneChild } from "tideforge";

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Beveled wooden crate with iron bands and a brass latch.",
  units: "meters",
  background: "#12151a",
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    iron: { color: "#2d3238", roughness: 0.48, metallic: 0.85, texture: "metal" },
    brass: { color: "#c39445", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 6000, bytes: 250_000, parts: 40, maxDimension: 2 },
  views: {
    hero: { eye: [1.15, 0.95, 1.35], target: [0, 0.28, 0], fov: 32 },
    low: { eye: [1.2, 0.26, 0.9], target: [0, 0.26, 0], fov: 34 },
  },
  build: () => {
    const W = 0.62, H = 0.5, D = 0.46;
    const children: SceneChild[] = [
      part("crate_box", box({ size: [W, H, D], bevel: 0.02 }), "oak", { pos: [0, H / 2, 0] }),
      part("band_left", box({ size: [0.055, H + 0.01, D + 0.01], bevel: 0.006 }), "iron", { pos: [-W * 0.3, H / 2, 0] }),
      part("band_right", box({ size: [0.055, H + 0.01, D + 0.01], bevel: 0.006 }), "iron", { pos: [W * 0.3, H / 2, 0] }),
      part("lid_seam", box({ size: [W + 0.012, 0.03, D + 0.012], bevel: 0.008 }), "iron", { pos: [0, H * 0.68, 0] }),
      part("latch", box({ size: [0.1, 0.085, 0.03], bevel: 0.012 }), "brass", { pos: [0, H * 0.68, D / 2 + 0.02] }),
    ];
    return [group("crate", children)];
  },
});
`;

const FURNITURE = `// REFERENCE: __TITLE__ — replace this line with your reference block (see tideforge-reference skill)
// silhouette: low wide table | size: 1.50 x 0.74 x 0.78 m | shapes: 6 box slats, 4 box legs, box aprons | palette: teak, iron | signature: slatted top, dark steel frame
import { defineAsset, group, part, box, mergeGeometries, transformGeometry, type Geometry, type SceneChild } from "tideforge";

function shifted(g: Geometry, dx: number, dy: number, dz: number): Geometry {
  return transformGeometry(g, { pos: [dx, dy, dz] });
}

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Slatted teak table with a slim black steel frame.",
  units: "meters",
  background: "#11161a",
  palette: {
    teak: { color: "#9a6e42", roughness: 0.76, metallic: 0.02, texture: "wood" },
    iron: { color: "#2a2e31", roughness: 0.48, metallic: 0.86, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 40, maxDimension: 3 },
  views: {
    hero: { eye: [2.4, 1.6, 2.1], target: [0, 0.42, 0], fov: 34 },
    low: { eye: [2.3, 0.5, 1.5], target: [0, 0.5, 0], fov: 36 },
  },
  build: () => {
    const W = 1.5, D = 0.78, TOP = 0.74;
    const slats: Geometry[] = [];
    const pitch = D / 6;
    for (let i = 0; i < 6; i++) {
      const z = -D / 2 + pitch * (i + 0.5);
      slats.push(shifted(box({ size: [W, 0.035, pitch * 0.82], bevel: 0.008 }), 0, TOP, z));
    }
    const top = mergeGeometries(slats);
    const legX = W / 2 - 0.12, legZ = D / 2 - 0.1;
    const legH = TOP - 0.0175;
    const frame: SceneChild[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const side = (sx < 0 ? "left" : "right") + "_" + (sz > 0 ? "front" : "back");
        frame.push(part("leg_" + side, box({ size: [0.06, legH, 0.06], bevel: 0.008 }), "iron", { pos: [sx * legX, legH / 2, sz * legZ] }));
      }
    }
    for (const sz of [-1, 1]) {
      frame.push(part("apron_long_" + (sz > 0 ? "front" : "back"), box({ size: [W - 0.2, 0.07, 0.035], bevel: 0.006 }), "iron", { pos: [0, TOP - 0.0525, sz * legZ] }));
    }
    for (const sx of [-1, 1]) {
      frame.push(part("apron_short_" + (sx < 0 ? "left" : "right"), box({ size: [0.035, 0.07, D - 0.16], bevel: 0.006 }), "iron", { pos: [sx * legX, TOP - 0.0525, 0] }));
    }
    return [group("table", [part("top", top, "teak"), ...frame])];
  },
});
`;

const VEHICLE = `// REFERENCE: __TITLE__ — replace this line with your reference block (see tideforge-reference skill)
// silhouette: compact hatchback | size: 1.80 x 1.32 x 4.36 m | shapes: bevel boxes body/cabin/roof, 4 cylinder wheels, box lights | palette: paint, glass, rubber, trim, chrome, lamp | signature: wedge cabin, red body, four wheels
import { defineAsset, group, part, box, cylinder, type SceneChild } from "tideforge";

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Simple city car blockout with glass cabin, wheels, grille and lights.",
  units: "meters",
  background: "#10151b",
  palette: {
    paint: { color: "#b23a32", roughness: 0.38, metallic: 0.08 },
    glass: { color: "#22303a", roughness: 0.1, metallic: 0.1 },
    rubber: { color: "#1d1f22", roughness: 0.92, metallic: 0.0 },
    trim: { color: "#2a2e33", roughness: 0.55, metallic: 0.25 },
    chrome: { color: "#b8bcc2", roughness: 0.28, metallic: 0.88, texture: "metal" },
    lamp: { color: "#ffe2a8", roughness: 0.3, metallic: 0.0, emissive: "#ffb347", emissiveStrength: 0.8 },
    tail: { color: "#b02020", roughness: 0.25, metallic: 0.0, emissive: "#7a0d0d", emissiveStrength: 0.6 },
  },
  budget: { triangles: 12000, bytes: 400_000, parts: 80, maxDimension: 6 },
  views: {
    hero: { eye: [3.4, 2.0, 4.4], target: [0, 0.65, 0], fov: 32 },
    rear: { eye: [-3.2, 1.8, -4.2], target: [0, 0.6, 0], fov: 34 },
  },
  build: () => {
    const children: SceneChild[] = [
      part("body", box({ size: [1.8, 0.42, 4.1], bevel: 0.14 }), "paint", { pos: [0, 0.52, 0] }),
      part("hood", box({ size: [1.66, 0.14, 1.25], bevel: 0.06 }), "paint", { pos: [0, 0.78, 1.32] }),
      part("trunk", box({ size: [1.66, 0.12, 0.8], bevel: 0.05 }), "paint", { pos: [0, 0.77, -1.6] }),
      part("cabin", box({ size: [1.52, 0.5, 1.9], bevel: 0.16 }), "glass", { pos: [0, 1.02, -0.2] }),
      part("roof", box({ size: [1.4, 0.06, 1.45], bevel: 0.03 }), "paint", { pos: [0, 1.29, -0.22] }),
      part("bumper_front", box({ size: [1.74, 0.16, 0.16], bevel: 0.05 }), "trim", { pos: [0, 0.42, 2.1] }),
      part("bumper_rear", box({ size: [1.74, 0.16, 0.16], bevel: 0.05 }), "trim", { pos: [0, 0.42, -2.1] }),
      part("grille", box({ size: [0.8, 0.13, 0.05], bevel: 0.02 }), "chrome", { pos: [0, 0.58, 2.06] }),
    ];
    for (const [x, z, tag] of [[-0.86, 1.3, "fl"], [0.86, 1.3, "fr"], [-0.86, -1.3, "rl"], [0.86, -1.3, "rr"]] as const) {
      children.push(part("wheel_" + tag, cylinder({ radius: 0.34, height: 0.24, segments: 20 }), "rubber", { pos: [x, 0.34, z], rot: [0, 0, Math.PI / 2] }));
    }
    children.push(
      part("headlight_l", box({ size: [0.3, 0.1, 0.06], bevel: 0.02 }), "lamp", { pos: [-0.56, 0.6, 2.05] }),
      part("headlight_r", box({ size: [0.3, 0.1, 0.06], bevel: 0.02 }), "lamp", { pos: [0.56, 0.6, 2.05] }),
      part("tail_l", box({ size: [0.28, 0.09, 0.05], bevel: 0.02 }), "tail", { pos: [-0.58, 0.62, -2.05] }),
      part("tail_r", box({ size: [0.28, 0.09, 0.05], bevel: 0.02 }), "tail", { pos: [0.58, 0.62, -2.05] }),
    );
    return [group("car", children)];
  },
});
`;

const BUILDING = `// REFERENCE: __TITLE__ — replace this line with your reference block (see tideforge-reference skill)
// silhouette: small gabled hut | size: 3.36 x 3.4 x 2.8 m | shapes: box walls/floor, extruded gables, 2 tilted box roof slabs | palette: siding, trim, door, roof, slab, glass | signature: front door, side window, pitched roof, chimney
import { defineAsset, group, part, box, extrude, type SceneChild } from "tideforge";

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Small gabled shed with plank walls, door, window, pitched roof and chimney.",
  units: "meters",
  background: "#11171c",
  palette: {
    siding: { color: "#8a6a48", roughness: 0.82, metallic: 0.02, texture: "wood" },
    trim: { color: "#5a4430", roughness: 0.78, metallic: 0.02, texture: "wood" },
    door: { color: "#6b3a28", roughness: 0.8, metallic: 0.02, texture: "wood" },
    roof: { color: "#3c4248", roughness: 0.85, metallic: 0.02, texture: "stone" },
    slab: { color: "#8c8982", roughness: 0.88, metallic: 0.0, texture: "stone" },
    glass: { color: "#a8c8d8", roughness: 0.08, metallic: 0.0, alpha: 0.4, doubleSided: true },
  },
  budget: { triangles: 10000, bytes: 350_000, parts: 60, maxDimension: 8 },
  views: {
    hero: { eye: [5.6, 3.5, 6.6], target: [0, 1.35, 0], fov: 32 },
    door: { eye: [1.6, 1.5, 3.8], target: [0, 1.25, 0], fov: 36 },
  },
  build: () => {
    const children: SceneChild[] = [
      part("floor_slab", box({ size: [3.2, 0.1, 2.6], bevel: 0.02 }), "slab", { pos: [0, 0.05, 0] }),
      part("wall_back", box({ size: [2.88, 2.2, 0.12], bevel: 0.01 }), "siding", { pos: [0, 1.2, -1.14] }),
      part("wall_left", box({ size: [0.12, 2.2, 2.28], bevel: 0.01 }), "siding", { pos: [-1.44, 1.2, 0] }),
      part("wall_right", box({ size: [0.12, 2.2, 2.28], bevel: 0.01 }), "siding", { pos: [1.44, 1.2, 0] }),
      part("wall_front_l", box({ size: [1.025, 2.2, 0.12], bevel: 0.01 }), "siding", { pos: [-0.9625, 1.2, 1.14] }),
      part("wall_front_r", box({ size: [1.025, 2.2, 0.12], bevel: 0.01 }), "siding", { pos: [0.9625, 1.2, 1.14] }),
      part("front_lintel", box({ size: [0.95, 0.25, 0.12], bevel: 0.01 }), "siding", { pos: [0, 2.175, 1.14] }),
      part("door", box({ size: [0.9, 1.9, 0.08], bevel: 0.02 }), "door", { pos: [0, 1.05, 1.17] }),
      part("door_trim_top", box({ size: [1.04, 0.08, 0.14], bevel: 0.02 }), "trim", { pos: [0, 2.04, 1.15] }),
      part("gable_front", extrude({ points: [[-1.5, 2.3], [1.5, 2.3], [0, 3.02]], depth: 0.12 }), "siding", { pos: [0, 0, 1.14] }),
      part("gable_back", extrude({ points: [[-1.5, 2.3], [1.5, 2.3], [0, 3.02]], depth: 0.12 }), "siding", { pos: [0, 0, -1.14] }),
      part("window_pane", box({ size: [0.05, 0.8, 0.9], bevel: 0.01 }), "glass", { pos: [1.5, 1.45, 0.25] }),
      part("window_sill", box({ size: [0.12, 0.07, 1.04], bevel: 0.01 }), "trim", { pos: [1.52, 1.02, 0.25] }),
      part("window_head", box({ size: [0.12, 0.07, 1.04], bevel: 0.01 }), "trim", { pos: [1.52, 1.88, 0.25] }),
    ];
    const angle = Math.atan2(0.8, 1.65);
    children.push(
      part("roof_left", box({ size: [1.9, 0.09, 2.8], bevel: 0.01 }), "roof", { pos: [-0.825, 2.7, 0], rot: [0, 0, angle] }),
      part("roof_right", box({ size: [1.9, 0.09, 2.8], bevel: 0.01 }), "roof", { pos: [0.825, 2.7, 0], rot: [0, 0, -angle] }),
      part("chimney", box({ size: [0.34, 0.8, 0.34], bevel: 0.02 }), "slab", { pos: [0.62, 3.0, -0.45] }),
    );
    return [group("shed", children)];
  },
});
`;

const CHARACTER = `// REFERENCE: __TITLE__ — replace this line with your reference block (see tideforge-reference skill)
// silhouette: standing humanoid | size: 0.66 x 1.96 x 0.34 m | shapes: sphere head/hands, cylinder limbs/torso, box boots/hips | palette: skin, jacket, trousers, leather, brass | signature: parka shoulders, boots, belt buckle
import { defineAsset, group, part, box, cylinder, sphere, type SceneChild } from "tideforge";

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Stylized humanoid character blockout (about 1.96 m) for proportions and later rigging.",
  units: "meters",
  background: "#12151a",
  palette: {
    skin: { color: "#c68b63", roughness: 0.62, metallic: 0.0 },
    jacket: { color: "#3d5a73", roughness: 0.78, metallic: 0.02, texture: "fabric" },
    trousers: { color: "#2f3238", roughness: 0.84, metallic: 0.02, texture: "fabric" },
    leather: { color: "#4a3324", roughness: 0.7, metallic: 0.02 },
    brass: { color: "#c39445", roughness: 0.32, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 40, maxDimension: 3 },
  views: {
    hero: { eye: [1.9, 1.5, 2.8], target: [0, 1.0, 0], fov: 32 },
    side: { eye: [2.9, 1.25, 0.2], target: [0, 1.0, 0], fov: 34 },
    back: { eye: [-1.8, 1.5, -2.8], target: [0, 1.0, 0], fov: 32 },
  },
  build: () => {
    const children: SceneChild[] = [
      part("boot_l", box({ size: [0.17, 0.12, 0.3], bevel: 0.03 }), "leather", { pos: [-0.115, 0.06, 0.04] }),
      part("boot_r", box({ size: [0.17, 0.12, 0.3], bevel: 0.03 }), "leather", { pos: [0.115, 0.06, 0.04] }),
      part("leg_l", cylinder({ radiusTop: 0.078, radiusBottom: 0.062, height: 0.8, segments: 14 }), "trousers", { pos: [-0.115, 0.52, 0] }),
      part("leg_r", cylinder({ radiusTop: 0.078, radiusBottom: 0.062, height: 0.8, segments: 14 }), "trousers", { pos: [0.115, 0.52, 0] }),
      part("hips", box({ size: [0.38, 0.2, 0.24], bevel: 0.06 }), "trousers", { pos: [0, 1.0, 0] }),
      part("belt", cylinder({ radius: 0.195, height: 0.07, segments: 18 }), "leather", { pos: [0, 1.1, 0] }),
      part("buckle", box({ size: [0.08, 0.06, 0.025], bevel: 0.01 }), "brass", { pos: [0, 1.1, 0.125] }),
      part("torso", cylinder({ radiusTop: 0.215, radiusBottom: 0.175, height: 0.56, segments: 18 }), "jacket", { pos: [0, 1.4, 0] }),
      part("shoulders", box({ size: [0.54, 0.12, 0.22], bevel: 0.05 }), "jacket", { pos: [0, 1.62, 0] }),
      part("arm_l", cylinder({ radiusTop: 0.062, radiusBottom: 0.05, height: 0.62, segments: 12 }), "jacket", { pos: [-0.285, 1.3, 0], rot: [0, 0, -0.14] }),
      part("arm_r", cylinder({ radiusTop: 0.062, radiusBottom: 0.05, height: 0.62, segments: 12 }), "jacket", { pos: [0.285, 1.3, 0], rot: [0, 0, 0.14] }),
      part("hand_l", sphere({ radius: 0.058, widthSegments: 12, heightSegments: 8 }), "skin", { pos: [-0.33, 0.96, 0] }),
      part("hand_r", sphere({ radius: 0.058, widthSegments: 12, heightSegments: 8 }), "skin", { pos: [0.33, 0.96, 0] }),
      part("neck", cylinder({ radius: 0.06, height: 0.1, segments: 12 }), "skin", { pos: [0, 1.66, 0] }),
      part("head", sphere({ radius: 0.14, widthSegments: 20, heightSegments: 14 }), "skin", { pos: [0, 1.81, 0], scale: [0.92, 1.05, 0.95] }),
    ];
    return [group("character", children)];
  },
});
`;

export const TEMPLATES: Record<TemplateName, { description: string; content: string }> = {
  prop: { description: "beveled wooden crate with iron bands and latch", content: PROP },
  furniture: { description: "slatted teak table with merged slats and steel frame", content: FURNITURE },
  vehicle: { description: "compact car blockout with glass cabin and wheels", content: VEHICLE },
  building: { description: "small gabled shed with door, window and chimney", content: BUILDING },
  character: { description: "stylized humanoid blockout for later rigging", content: CHARACTER },
};

export function isTemplateName(value: string): value is TemplateName {
  return (TEMPLATE_NAMES as readonly string[]).includes(value);
}

export function templateTitle(name: string): string {
  return name
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Render a starter recipe for `name` from one of the five templates. */
export function renderTemplate(template: TemplateName, name: string): string {
  return TEMPLATES[template].content.split("__NAME__").join(name).split("__TITLE__").join(templateTitle(name));
}
