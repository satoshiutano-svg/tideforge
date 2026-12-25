// Realistic, textured starter templates for `tideforge new <template> <name>`.
// Each template compiles clean with zero errors and textures every major surface, so an agent
// edits object-specific parts instead of authoring a recipe from zero.

export interface RecipeTemplate {
  name: string;
  summary: string;
  reference: string;
  source: string;
}

const LANTERN_SOURCE = `import {
  defineAsset, group, part, box, cylinder, cone, torus, lathe, mergeGeometries,
  type Geometry, type SceneChild,
} from "tideforge";

// Lathe profile bottom-to-top (r >= 0, closes at r = 0).
const RING: Array<[number, number]> = [
  [0.10, 0.0], [0.20, 0.0], [0.22, 0.03], [0.22, 0.07], [0.16, 0.11], [0.14, 0.14],
  [0, 0.14],
];

// Four cage bars merged into one part.
const CAGE_BARS: Geometry[] = [];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
  const g = box({ size: [0.02, 0.34, 0.02], bevel: 0.003 });
  const x = Math.cos(a) * 0.174, z = Math.sin(a) * 0.174;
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
  name: "__NAME__",
  title: "__TITLE__",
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
      part("cap", cone({ radius: 0.24, height: 0.13, segments: 24 }), "brass", { pos: [0, 0.545, 0] }),
      part("vent", cylinder({ radius: 0.06, height: 0.05, segments: 16 }), "iron", { pos: [0, 0.63, 0] }),
      part("handle", torus({ radius: 0.15, tube: 0.013, radialSegments: 8, tubularSegments: 28, arc: Math.PI }), "brass", {
        pos: [0, 0.54, 0],
        rot: [-Math.PI / 2, 0, 0],
      }),
    ];
    return [group("lantern_body", children)];
  },
});
`;

const BENCH_SOURCE = `import {
  defineAsset, group, part, box, cylinder, mergeGeometries, quatFromEulerXYZ,
  type Geometry, type SceneChild,
} from "tideforge";

function shift(g: Geometry, dx: number, dy: number, dz: number): Geometry {
  const p = new Float32Array(g.positions);
  for (let i = 0; i < p.length; i += 3) {
    p[i] += dx;
    p[i + 1] += dy;
    p[i + 2] += dz;
  }
  return { positions: p, normals: g.normals, indices: g.indices };
}

const WIDTH = 1.9;
const slats: Geometry[] = [];
for (let i = 0; i < 4; i++) {
  slats.push(shift(box({ size: [WIDTH, 0.035, 0.105], bevel: 0.008 }), 0, 0.45, -0.18 + i * 0.12));
}
for (let i = 0; i < 3; i++) {
  slats.push(
    shift(
      box({ size: [WIDTH, 0.105, 0.03], bevel: 0.008 }),
      0, 0.62 + i * 0.13, -0.255 - i * 0.025,
    ),
  );
}
const seatAndBack = mergeGeometries(slats);

const ironParts: SceneChild[] = [];
for (const x of [-WIDTH / 2 + 0.14, WIDTH / 2 - 0.14]) {
  const side = x < 0 ? "left" : "right";
  ironParts.push(
    part(\`leg_front_\${side}\`, box({ size: [0.045, 0.44, 0.045], bevel: 0.006 }), "iron", { pos: [x, 0.22, 0.18] }),
    part(\`leg_back_\${side}\`, box({ size: [0.045, 0.9, 0.045], bevel: 0.006 }), "iron", {
      pos: [x, 0.45, -0.24],
      rot: [-0.16, 0, 0],
    }),
    part(\`arm_\${side}\`, box({ size: [0.055, 0.04, 0.5], bevel: 0.008 }), "iron", { pos: [x, 0.66, 0.0] }),
    part(\`arm_post_\${side}\`, box({ size: [0.04, 0.22, 0.04], bevel: 0.006 }), "iron", { pos: [x, 0.55, 0.19] }),
    part(\`brace_\${side}\`, cylinder({ radius: 0.018, height: 0.62, segments: 10 }), "iron", {
      pos: [x, 0.22, 0.0],
      quat: quatFromEulerXYZ([Math.PI / 2, 0, 0]),
    }),
  );
}

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Teak-slat garden bench with a wrought-iron frame and armrests.",
  units: "meters",
  background: "#101712",
  palette: {
    teak: { color: "#9a6e42", roughness: 0.76, metallic: 0.02, texture: "wood" },
    iron: { color: "#2a2e31", roughness: 0.48, metallic: 0.86, texture: "metal" },
    bolt: { color: "#8d8f92", roughness: 0.38, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 60, maxDimension: 3 },
  views: {
    hero: { eye: [2.5, 1.3, 2.6], target: [0, 0.5, 0], fov: 32 },
    closeup: { eye: [0.9, 0.85, 1.2], target: [0, 0.55, -0.05], fov: 32 },
  },
  build: () => [
    group("bench", [
      part("slats", seatAndBack, "teak"),
      ...ironParts,
      ...[-WIDTH / 2 + 0.14, WIDTH / 2 - 0.14].map((x) =>
        part(\`arm_cap_\${x < 0 ? "left" : "right"}\`, box({ size: [0.075, 0.045, 0.52], bevel: 0.012 }), "teak", {
          pos: [x, 0.695, 0.0],
        }),
      ),
      ...[0.18, -0.24].flatMap((z) =>
        [-WIDTH / 2 + 0.14, WIDTH / 2 - 0.14].map((x) =>
          part(\`bolt_\${x < 0 ? "l" : "r"}_\${z > 0 ? "f" : "b"}\`, cylinder({ radius: 0.015, height: 0.055, segments: 10 }), "bolt", {
            pos: [x, 0.69, z],
            rot: [0, 0, Math.PI / 2],
          }),
        ),
      ),
    ]),
  ],
});
`;

const CRATE_SOURCE = `import {
  defineAsset, group, part, box, cylinder, mergeGeometries, transformGeometry,
  type Geometry, type SceneChild,
} from "tideforge";

const bands: Geometry[] = [-0.24, 0.24].map((x) =>
  transformGeometry(box({ size: [0.07, 0.5, 0.61], bevel: 0.006 }), { pos: [x, 0.31, 0] }),
);
const bandGeometry = mergeGeometries(bands);

const sideHandles: SceneChild[] = [-1, 1].flatMap((s) => {
  const side = s < 0 ? "left" : "right";
  return [
    part(\`handle_grip_\${side}\`, cylinder({ radius: 0.018, height: 0.17, segments: 12 }), "iron", {
      pos: [s * 0.425, 0.34, 0],
      rot: [Math.PI / 2, 0, 0],
    }),
    part(\`handle_mount_a_\${side}\`, box({ size: [0.035, 0.03, 0.045], bevel: 0.006 }), "iron", {
      pos: [s * 0.405, 0.34, 0.075],
    }),
    part(\`handle_mount_b_\${side}\`, box({ size: [0.035, 0.03, 0.045], bevel: 0.006 }), "iron", {
      pos: [s * 0.405, 0.34, -0.075],
    }),
  ];
});

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Oak storage chest with iron strap bands, brass latch and side handles.",
  units: "meters",
  background: "#12110f",
  palette: {
    oak: { color: "#8a5a32", roughness: 0.8, metallic: 0.02, texture: "wood" },
    oakDark: { color: "#6a4426", roughness: 0.82, metallic: 0.02, texture: "wood" },
    iron: { color: "#2c3038", roughness: 0.48, metallic: 0.86, texture: "metal" },
    brass: { color: "#c39445", roughness: 0.3, metallic: 0.92, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 60, maxDimension: 3 },
  views: {
    hero: { eye: [1.25, 0.95, 1.45], target: [0, 0.33, 0], fov: 32 },
    closeup: { eye: [0.62, 0.56, 0.92], target: [0, 0.4, 0.25], fov: 32 },
  },
  build: () => [
    group("chest", [
      part("plinth", box({ size: [0.82, 0.06, 0.64], bevel: 0.012 }), "oakDark", { pos: [0, 0.07, 0] }),
      part("body", box({ size: [0.78, 0.4, 0.58], bevel: 0.02 }), "oak", { pos: [0, 0.29, 0] }),
      part("body_trim", box({ size: [0.8, 0.03, 0.6], bevel: 0.006 }), "oakDark", { pos: [0, 0.48, 0] }),
      part("lid", box({ size: [0.82, 0.11, 0.63], bevel: 0.022 }), "oak", { pos: [0, 0.55, 0] }),
      part("lid_top", box({ size: [0.74, 0.035, 0.55], bevel: 0.012 }), "oakDark", { pos: [0, 0.615, 0] }),
      part("bands", bandGeometry, "iron"),
      part("latch_plate", box({ size: [0.14, 0.16, 0.02], bevel: 0.006 }), "iron", { pos: [0, 0.43, 0.3] }),
      part("latch", box({ size: [0.1, 0.12, 0.035], bevel: 0.008 }), "brass", { pos: [0, 0.43, 0.315] }),
      part("hinge_left", box({ size: [0.12, 0.035, 0.07], bevel: 0.008 }), "brass", { pos: [-0.24, 0.51, -0.31] }),
      part("hinge_right", box({ size: [0.12, 0.035, 0.07], bevel: 0.008 }), "brass", { pos: [0.24, 0.51, -0.31] }),
      ...sideHandles,
    ]),
  ],
});
`;

const HOUSE_SOURCE = `import {
  defineAsset, group, part, box, sphere, extrude, mergeGeometries, transformGeometry,
  type Geometry, type SceneChild,
} from "tideforge";

const a = Math.atan2(1.4, 2.6);
const doorZ = 2.0;
const winZ = 2.05;

function windowUnit(cx: number, tag: string): SceneChild[] {
  const cy = 1.7;
  return [
    part(\`glass_\${tag}\`, box({ size: [0.8, 0.9, 0.04], bevel: 0.004 }), "glass", { pos: [cx, cy, 2.02] }),
    part(\`sill_\${tag}\`, box({ size: [1.0, 0.08, 0.12], bevel: 0.01 }), "trim", { pos: [cx, 1.21, winZ] }),
    part(\`head_\${tag}\`, box({ size: [1.0, 0.08, 0.12], bevel: 0.01 }), "trim", { pos: [cx, 2.19, winZ] }),
    part(\`jamb_l_\${tag}\`, box({ size: [0.08, 0.98, 0.12], bevel: 0.01 }), "trim", { pos: [cx - 0.5, cy, winZ] }),
    part(\`jamb_r_\${tag}\`, box({ size: [0.08, 0.98, 0.12], bevel: 0.01 }), "trim", { pos: [cx + 0.5, cy, winZ] }),
    part(\`mullion_v_\${tag}\`, box({ size: [0.045, 0.9, 0.08], bevel: 0.006 }), "trim", { pos: [cx, cy, winZ] }),
    part(\`mullion_h_\${tag}\`, box({ size: [0.8, 0.045, 0.08], bevel: 0.006 }), "trim", { pos: [cx, cy, winZ] }),
  ];
}

const gableLeft: Geometry = extrude({ points: [[-2.5, 2.85], [2.5, 2.85], [0, 4.1]], depth: 0.2 });

export default defineAsset({
  name: "__NAME__",
  title: "__TITLE__",
  description: "Timber cottage with concrete foundation, brick chimney, glazed windows and shingle roof.",
  units: "meters",
  background: "#0f1418",
  palette: {
    siding: { color: "#8a6a48", roughness: 0.82, metallic: 0.02, texture: "wood" },
    trim: { color: "#5a4430", roughness: 0.78, metallic: 0.02, texture: "wood" },
    door: { color: "#6b3a28", roughness: 0.8, metallic: 0.02, texture: "wood" },
    roof: { color: "#3c4248", roughness: 0.85, metallic: 0.02, texture: "stone" },
    masonry: { color: "#9c5a44", roughness: 0.88, metallic: 0, texture: "brick" },
    slab: { color: "#8c8982", roughness: 0.88, metallic: 0, texture: "concrete" },
    brass: { color: "#c39445", roughness: 0.3, metallic: 0.92, texture: "metal" },
    glass: { color: "#a8c8d8", roughness: 0.08, metallic: 0, alpha: 0.4, doubleSided: true },
  },
  budget: { triangles: 30000, bytes: 1_200_000, parts: 150, maxDimension: 10 },
  views: {
    hero: { eye: [7.5, 4.6, 8.6], target: [0, 2.0, 0], fov: 32 },
    closeup: { eye: [2.9, 1.5, 5.0], target: [0, 1.4, 1.9], fov: 32 },
  },
  build: () => {
    const children: SceneChild[] = [
      part("foundation", box({ size: [5.2, 0.25, 4.2], bevel: 0.02 }), "slab", { pos: [0, 0.125, 0] }),
      part("wall_back", box({ size: [5.0, 2.6, 0.2], bevel: 0.015 }), "siding", { pos: [0, 1.55, -1.9] }),
      part("wall_left", box({ size: [0.2, 2.6, 3.8], bevel: 0.015 }), "siding", { pos: [-2.4, 1.55, 0] }),
      part("wall_right", box({ size: [0.2, 2.6, 3.8], bevel: 0.015 }), "siding", { pos: [2.4, 1.55, 0] }),
      part("wall_front_l", box({ size: [2.0, 2.6, 0.2], bevel: 0.015 }), "siding", { pos: [-1.5, 1.55, 1.9] }),
      part("wall_front_r", box({ size: [2.0, 2.6, 0.2], bevel: 0.015 }), "siding", { pos: [1.5, 1.55, 1.9] }),
      part("wall_lintel", box({ size: [1.0, 0.5, 0.2], bevel: 0.015 }), "siding", { pos: [0, 2.6, 1.9] }),
      part("gable_front", gableLeft, "siding", { pos: [0, 0, 1.9] }),
      part("gable_back", gableLeft, "siding", { pos: [0, 0, -1.9] }),
      part("roof_right", box({ size: [2.95, 0.14, 4.4], bevel: 0.02 }), "roof", { pos: [1.3, 3.55, 0], rot: [0, 0, -a] }),
      part("roof_left", box({ size: [2.95, 0.14, 4.4], bevel: 0.02 }), "roof", { pos: [-1.3, 3.55, 0], rot: [0, 0, a] }),
      part("chimney_stack", box({ size: [0.55, 1.8, 0.55], bevel: 0.02 }), "masonry", { pos: [1.5, 3.8, -0.8] }),
      part("chimney_cap", box({ size: [0.7, 0.1, 0.7], bevel: 0.015 }), "slab", { pos: [1.5, 4.74, -0.8] }),
      part("door", box({ size: [0.94, 2.08, 0.08], bevel: 0.012 }), "door", { pos: [0, 1.29, 1.93] }),
      part("door_batten_low", box({ size: [0.8, 0.08, 0.03], bevel: 0.008 }), "trim", { pos: [0, 0.82, 1.99] }),
      part("door_batten_high", box({ size: [0.8, 0.08, 0.03], bevel: 0.008 }), "trim", { pos: [0, 1.76, 1.99] }),
      part("door_jamb_l", box({ size: [0.1, 2.2, 0.12], bevel: 0.01 }), "trim", { pos: [-0.55, 1.35, doorZ] }),
      part("door_jamb_r", box({ size: [0.1, 2.2, 0.12], bevel: 0.01 }), "trim", { pos: [0.55, 1.35, doorZ] }),
      part("door_header", box({ size: [1.2, 0.1, 0.12], bevel: 0.01 }), "trim", { pos: [0, 2.4, doorZ] }),
      part("door_knob", sphere({ radius: 0.035, widthSegments: 14, heightSegments: 10 }), "brass", { pos: [0.34, 1.3, 1.99] }),
      ...windowUnit(-1.45, "left"),
      ...windowUnit(1.45, "right"),
      part("step", box({ size: [1.4, 0.15, 0.6], bevel: 0.015 }), "slab", { pos: [0, 0.075, 2.35] }),
    ];
    return [group("cottage", children)];
  },
});
`;

export const TEMPLATES: RecipeTemplate[] = [
  {
    name: "lantern",
    summary: "Brass storm lantern with wooden base, merged cage and emissive glass (10 parts).",
    reference: "REFERENCE lantern (assumed: true)\nsilhouette: compact cylindrical storm lantern\nsize: 0.45 x 0.70 x 0.45 m\nmaterials: oak wood base, brass + iron metal, warm emissive glass\npalette: #5a341c oak, #c39545 brass, #2c3036 iron, #ffd58a glass\nsignature: four-bar cage, vent cap, carry handle",
    source: LANTERN_SOURCE,
  },
  {
    name: "bench",
    summary: "Teak-slat garden bench with wrought-iron frame and armrests (17 parts).",
    reference: "REFERENCE garden bench (assumed: true)\nsilhouette: wide low bench with slatted seat and back\nsize: 1.90 x 0.93 x 0.64 m\nmaterials: teak wood slats, iron metal frame and bolts\npalette: #9a6e42 teak, #2a2e31 iron, #8d8f92 bolts\nsignature: merged slats, curved back, armrests with bolt caps",
    source: BENCH_SOURCE,
  },
  {
    name: "crate",
    summary: "Oak storage chest with iron strap bands, brass latch and side handles (16 parts).",
    reference: "REFERENCE storage chest (assumed: true)\nsilhouette: low rectangular chest with slightly overhanging lid\nsize: 0.82 x 0.63 x 0.64 m\nmaterials: oak wood panels, iron metal bands + handles, brass latch + hinges\npalette: #8a5a32 oak, #6a4426 dark oak, #2c3038 iron, #c39445 brass\nsignature: two iron strap bands, front latch plate, side handles, rear hinges",
    source: CRATE_SOURCE,
  },
  {
    name: "house",
    summary: "Timber cottage with concrete foundation, glazed windows, chimney and shingle roof (35 parts).",
    reference: "REFERENCE timber cottage (assumed: true)\nsilhouette: rectangular cottage with pitched gable roof and chimney\nsize: 5.2 x 4.8 x 4.2 m\nmaterials: timber siding + trim, stone roof, brick chimney, concrete slab, glass panes\npalette: #8a6a48 siding, #5a4430 trim, #3c4248 roof, #9c5a44 brick, #8c8982 concrete\nsignature: centered door with trim, two framed windows, overhanging gable roof, brick chimney",
    source: HOUSE_SOURCE,
  },
];

export const TEMPLATE_NAMES = TEMPLATES.map((t) => t.name);

export function getTemplate(name: string): RecipeTemplate | undefined {
  return TEMPLATES.find((t) => t.name === name);
}

export function titleFromName(name: string): string {
  return name
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/** Render a template recipe source for the given asset name (validates snake_case names). */
export function renderTemplate(templateName: string, assetName: string): string {
  const tpl = getTemplate(templateName);
  if (!tpl) throw new Error(`unknown template "${templateName}" (allowed: ${TEMPLATE_NAMES.join(", ")})`);
  if (!/^[a-z][a-z0-9_]*$/.test(assetName)) {
    throw new Error(`asset name must be lowercase letters, digits and underscores (e.g. storm_lantern), got "${assetName}"`);
  }
  const title = titleFromName(assetName);
  const ref = tpl.reference.replace(/REFERENCE [^\n]+/, `REFERENCE ${assetName} (assumed: true)`);
  return `// ${title} — scaffolded from the "${tpl.name}" template. Edit parts/palette to match the real object.\n// ${ref.split("\n").join("\n// ")}\n${tpl.source.replaceAll("__NAME__", assetName).replaceAll("__TITLE__", title)}`;
}

export function templateCatalog(): Array<{ name: string; summary: string }> {
  return TEMPLATES.map((t) => ({ name: t.name, summary: t.summary }));
}
