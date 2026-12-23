// Example: garden bench (1.9 m wide). Shows boxes, bevels, cylinders, merged
// slats, procedural wood/metal textures and grouped transforms.
import {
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
    part(`leg_front_${side}`, box({ size: [0.045, 0.44, 0.045], bevel: 0.006 }), "iron", { pos: [x, 0.22, 0.18] }),
    part(`leg_back_${side}`, box({ size: [0.045, 0.9, 0.045], bevel: 0.006 }), "iron", {
      pos: [x, 0.45, -0.24],
      rot: [-0.16, 0, 0],
    }),
    part(`arm_${side}`, box({ size: [0.055, 0.04, 0.5], bevel: 0.008 }), "iron", { pos: [x, 0.66, 0.0] }),
    part(`arm_post_${side}`, box({ size: [0.04, 0.22, 0.04], bevel: 0.006 }), "iron", { pos: [x, 0.55, 0.19] }),
    part(`brace_${side}`, cylinder({ radius: 0.018, height: 0.62, segments: 10 }), "iron", {
      pos: [x, 0.22, 0.0],
      quat: quatFromEulerXYZ([Math.PI / 2, 0, 0]),
    }),
  );
}

export default defineAsset({
  name: "garden_bench",
  title: "Garden Bench",
  description: "Teak-slat garden bench with a wrought-iron frame and armrests.",
  units: "meters",
  background: "#101712",
  palette: {
    teak: { color: "#9a6e42", roughness: 0.76, metallic: 0.02, texture: "wood" },
    iron: { color: "#2a2e31", roughness: 0.48, metallic: 0.86, texture: "metal" },
    bolt: { color: "#8d8f92", roughness: 0.38, metallic: 0.9, texture: "metal" },
  },
  budget: { triangles: 8000, bytes: 300_000, parts: 60, maxDimension: 3 },
  build: () => [
    group("bench", [
      part("slats", seatAndBack, "teak"),
      ...ironParts,
      ...[-WIDTH / 2 + 0.14, WIDTH / 2 - 0.14].map((x) =>
        part(`arm_cap_${x < 0 ? "left" : "right"}`, box({ size: [0.075, 0.045, 0.52], bevel: 0.012 }), "teak", {
          pos: [x, 0.695, 0.0],
        }),
      ),
      ...[0.18, -0.24].flatMap((z) =>
        [-WIDTH / 2 + 0.14, WIDTH / 2 - 0.14].map((x) =>
          part(`bolt_${x < 0 ? "l" : "r"}_${z > 0 ? "f" : "b"}`, cylinder({ radius: 0.015, height: 0.055, segments: 10 }), "bolt", {
            pos: [x, 0.69, z],
            rot: [0, 0, Math.PI / 2],
          }),
        ),
      ),
    ]),
  ],
});
