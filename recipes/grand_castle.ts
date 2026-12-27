// REFERENCE
// subject: Grand Medieval Royal Castle (showcase cover asset, front +Z, Y-up, metres, base on y = 0)
// assumed: true (built to match approved 3D architectural preview render)
// proportions: ~36 m wide (X) x ~30 m deep (Z) plinth; dry moat at front z=+13..+17.5 with perimeter parapet;
//   curtain walls 8.5 m (crenellated to 9.8 m); 4 corner towers R=2.6 m H=15 m (cone roofs to 19.5 m);
//   twin gatehouse towers R=2.3 m H=16 m (cone roofs to 20.5 m); great keep 14x14 m H=21 m (pyramid roof to 29 m,
//   4 corner turrets to 27.5 m); great hall 6x11.2 m on left courtyard; chapel 5.5x6.6 m on right courtyard;
//   game-ready hollow interiors inside gatehouse passage, great keep, great hall, and chapel.
// materials: weathered ashlar grey stone (stoneGrey), warm limestone trim (stoneLight), dark slate roofs (slateRoof),
//   aged oak timber (oakWood), forged dark iron (iron), royal crimson wool banners (bannerRed),
//   dark reflective glass (windowGlass), warm emissive torch flames (torchFlame).
// signature details: stone-lined dry moat with outer stepped stair & retaining parapet, lowered oak drawbridge with
//   catenary iron chains, voussoir arch gatehouse with heater shield & half-raised spiked portcullis,
//   open iron-strapped oak doors, ribbed conical slate roofs with iron finials & waving red pennants,
//   great keep with dormers, exterior stone stair & interior hearth/mezzanine/table, great hall with chimneys & buttresses,
//   chapel with bell-cote & rose window, courtyard well, hay cart, barrels, crates, weapon rack, dummy, braziers.

import {
  defineAsset,
  group,
  part,
  box,
  cylinder,
  cone,
  sphere,
  torus,
  lathe,
  loft,
  tube,
  extrude,
  transformGeometry,
  mergeGeometries,
  TAU,
} from "tideforge";

// ── Shared geometry helpers (pure JS-compatible TS, no type annotations) ────

function merge(list) {
  return list.length === 1 ? list[0] : mergeGeometries(list);
}

function addBox(arr, size, pos, rot, bevel) {
  const b = bevel !== undefined ? bevel : 0;
  const g = b > 0 ? box({ size: size, bevel: b }) : box({ size: size });
  arr.push(transformGeometry(g, { pos: pos || [0, 0, 0], rot: rot || [0, 0, 0] }));
}

function addCyl(arr, rTop, rBot, h, pos, rot, segs) {
  const g = cylinder({
    radiusTop: rTop,
    radiusBottom: rBot,
    height: h,
    segments: segs || 12,
  });
  arr.push(transformGeometry(g, { pos: pos || [0, 0, 0], rot: rot || [0, 0, 0] }));
}

function addCone(arr, r, h, pos, rot, segs) {
  const g = cone({ radius: r, height: h, segments: segs || 10 });
  arr.push(transformGeometry(g, { pos: pos || [0, 0, 0], rot: rot || [0, 0, 0] }));
}

function addSphere(arr, r, pos, ws, hs) {
  const g = sphere({ radius: r, widthSegments: ws || 8, heightSegments: hs || 6 });
  arr.push(transformGeometry(g, { pos: pos || [0, 0, 0] }));
}

function addTorus(arr, r, tubeR, pos, rot, rSeg, tSeg, arc) {
  const g = torus({
    radius: r,
    tube: tubeR,
    radialSegments: rSeg || 6,
    tubularSegments: tSeg || 10,
    arc: arc,
  });
  arr.push(transformGeometry(g, { pos: pos || [0, 0, 0], rot: rot || [0, 0, 0] }));
}

// Create a row of merlons + stone coping caps along local X (unbeveled for lean GLB byte count)
function makeMerlonRow(length, merlonW, merlonH, merlonD, gap, yBase, pos, rot) {
  const bodies = [];
  const caps = [];
  const pitch = merlonW + gap;
  const count = Math.max(1, Math.floor((length + gap) / pitch));
  const totalW = count * merlonW + (count - 1) * gap;
  const startX = -totalW / 2 + merlonW / 2;
  for (let i = 0; i < count; i++) {
    const x = startX + i * pitch;
    addBox(bodies, [merlonW, merlonH, merlonD], [x, yBase + merlonH / 2, 0], [0, 0, 0], 0);
    addBox(caps, [merlonW + 0.14, 0.14, merlonD + 0.14], [x, yBase + merlonH + 0.07, 0], [0, 0, 0], 0);
  }
  return {
    body: transformGeometry(merge(bodies), { pos: pos, rot: rot || [0, 0, 0] }),
    cap: transformGeometry(merge(caps), { pos: pos, rot: rot || [0, 0, 0] }),
  };
}

// Circular ring of merlons, caps, and corbels for round towers
function makeTowerCrown(radius, count, yCorbel, yMerlon, merlonW, merlonH, merlonD) {
  const corbels = [];
  const merlons = [];
  const caps = [];
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    // Double stepped corbel bracket underneath parapet overhang
    addBox(
      corbels,
      [0.34, 0.34, 0.56],
      [(radius + 0.06) * sinA, yCorbel + 0.17, (radius + 0.06) * cosA],
      [0, a, 0],
      0
    );
    addBox(
      corbels,
      [0.38, 0.28, 0.72],
      [(radius + 0.16) * sinA, yCorbel + 0.48, (radius + 0.16) * cosA],
      [0, a, 0],
      0
    );
    // Merlon block + coping cap
    addBox(
      merlons,
      [merlonW, merlonH, merlonD],
      [(radius + 0.18) * sinA, yMerlon + merlonH / 2, (radius + 0.18) * cosA],
      [0, a, 0],
      0
    );
    addBox(
      caps,
      [merlonW + 0.12, 0.13, merlonD + 0.12],
      [(radius + 0.18) * sinA, yMerlon + merlonH + 0.065, (radius + 0.18) * cosA],
      [0, a, 0],
      0
    );
  }
  return {
    corbels: merge(corbels),
    merlons: merge(merlons),
    caps: merge(caps),
  };
}

// Alternating vertical corner quoins
function addQuoinColumn(arr, x, z, yStart, yEnd, stepH, wBig, wSmall, depth, rotY) {
  const n = Math.floor((yEnd - yStart) / stepH);
  for (let i = 0; i < n; i++) {
    const y = yStart + i * stepH + stepH / 2;
    const isBig = i % 2 === 0;
    const w = isBig ? wBig : wSmall;
    const d = isBig ? wSmall : depth;
    addBox(arr, [w, stepH * 0.92, d], [x, y, z], [0, rotY || 0, 0], 0);
  }
}

// Raised ribs along a conical roof
function makeConeRoofRibs(baseR, h, numRibs, ribRadius) {
  const ribs = [];
  for (let i = 0; i < numRibs; i++) {
    const a = (i * TAU) / numRibs;
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);
    const pts = [
      [baseR * sinA, 0.04, baseR * cosA],
      [baseR * 0.56 * sinA, h * 0.44, baseR * 0.56 * cosA],
      [0.05 * sinA, h - 0.05, 0.05 * cosA],
    ];
    ribs.push(tube({ points: pts, radius: ribRadius || 0.055, radialSegments: 5 }));
  }
  return merge(ribs);
}

// Wavy hanging banner (vertical cloth hanging down from a crossbar at y=0, facing +Z)
function makeHangingBanner(w, h) {
  const sections = [];
  const rows = 4;
  const thick = 0.05;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const y = -t * h;
    const waveZ = Math.sin(t * Math.PI * 2.1) * 0.08 * t;
    const halfW = (w / 2) * (i === rows ? 0.62 : 1);
    sections.push({
      z: y,
      points: [
        [-halfW, -thick / 2 + waveZ],
        [halfW, -thick / 2 + waveZ],
        [halfW, thick / 2 + waveZ],
        [-halfW, thick / 2 + waveZ],
      ],
    });
  }
  return transformGeometry(loft({ sections: sections, cap: true }), {
    rot: [-Math.PI / 2, 0, 0],
  });
}

// Wavy horizontal pennant flag (pointing +X from pole at x=0)
function makePennant(len, baseH) {
  const sections = [];
  const steps = 5;
  const thick = 0.045;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = t * len;
    const halfH = (baseH / 2) * (1 - 0.82 * t);
    const wave = Math.sin(t * Math.PI * 2.4) * 0.14 * t;
    sections.push({
      z: x,
      points: [
        [-thick / 2 + wave, -halfH],
        [thick / 2 + wave, -halfH],
        [thick / 2 + wave, halfH],
        [-thick / 2 + wave, halfH],
      ],
    });
  }
  return transformGeometry(loft({ sections: sections, cap: true }), {
    rot: [0, Math.PI / 2, 0],
  });
}

// Recessed arrow slit (dark recessed slot + limestone sill + lintel)
function addArrowSlit(stoneArr, ironArr, pos, rotY, h) {
  const hh = h || 1.35;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  addBox(ironArr, [0.18, hh, 0.16], [pos[0], pos[1], pos[2]], [0, rotY, 0], 0);
  addBox(ironArr, [0.46, 0.14, 0.16], [pos[0], pos[1] + hh * 0.16, pos[2]], [0, rotY, 0], 0);
  const ox = s * 0.08;
  const oz = c * 0.08;
  addBox(stoneArr, [0.56, 0.16, 0.28], [pos[0] + ox, pos[1] - hh / 2 - 0.08, pos[2] + oz], [0, rotY, 0], 0);
  addBox(stoneArr, [0.56, 0.16, 0.28], [pos[0] + ox, pos[1] + hh / 2 + 0.08, pos[2] + oz], [0, rotY, 0], 0);
  addBox(stoneArr, [0.14, hh + 0.06, 0.22], [pos[0] + ox - c * 0.16, pos[1], pos[2] + oz + s * 0.16], [0, rotY, 0], 0);
  addBox(stoneArr, [0.14, hh + 0.06, 0.22], [pos[0] + ox + c * 0.16, pos[1], pos[2] + oz - s * 0.16], [0, rotY, 0], 0);
}

// Recessed arched window with stone surround, sill, center mullion, and dark glass
function addArchedWindow(stoneArr, glassArr, ironArr, pos, rotY, w, h) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const hw = w / 2;
  const rectH = h * 0.68;
  const archR = hw;
  addBox(glassArr, [w * 0.9, rectH, 0.08], [pos[0], pos[1] - h * 0.12, pos[2]], [0, rotY, 0], 0);
  addCyl(
    glassArr,
    archR * 0.9,
    archR * 0.9,
    0.08,
    [pos[0], pos[1] - h * 0.12 + rectH / 2, pos[2]],
    [Math.PI / 2, rotY, 0],
    12
  );
  addBox(ironArr, [w * 0.94, rectH, 0.05], [pos[0] - s * 0.06, pos[1] - h * 0.12, pos[2] - c * 0.06], [0, rotY, 0], 0);
  addBox(stoneArr, [0.12, rectH + archR * 0.85, 0.20], [pos[0] + s * 0.05, pos[1] + h * 0.02, pos[2] + c * 0.05], [0, rotY, 0], 0);
  addBox(stoneArr, [w * 0.94, 0.11, 0.20], [pos[0] + s * 0.05, pos[1] + rectH * 0.18, pos[2] + c * 0.05], [0, rotY, 0], 0);
  const ox = s * 0.12;
  const oz = c * 0.12;
  addBox(stoneArr, [0.22, rectH + 0.1, 0.30], [pos[0] + ox - c * (hw + 0.09), pos[1] - h * 0.12, pos[2] + oz + s * (hw + 0.09)], [0, rotY, 0], 0);
  addBox(stoneArr, [0.22, rectH + 0.1, 0.30], [pos[0] + ox + c * (hw + 0.09), pos[1] - h * 0.12, pos[2] + oz - s * (hw + 0.09)], [0, rotY, 0], 0);
  addBox(stoneArr, [w + 0.44, 0.20, 0.38], [pos[0] + ox, pos[1] - h * 0.12 - rectH / 2 - 0.1, pos[2] + oz], [0, rotY, 0], 0);
  const nV = 7;
  for (let i = 0; i < nV; i++) {
    const a = (Math.PI * (i + 0.5)) / nV;
    const vx = Math.cos(a) * (archR + 0.11);
    const vy = Math.sin(a) * (archR + 0.11);
    addBox(
      stoneArr,
      [0.24, 0.22, 0.30],
      [pos[0] + ox + c * vx, pos[1] - h * 0.12 + rectH / 2 + vy, pos[2] + oz - s * vx],
      [0, rotY, a - Math.PI / 2],
      0
    );
  }
}

// Round rose window with stone ring + 8 radial spokes + glass
function makeRoseWindow(radius) {
  const stone = [];
  const glass = [];
  addTorus(stone, radius, 0.15, [0, 0, 0.08], [Math.PI / 2, 0, 0], 6, 18);
  addTorus(stone, radius * 0.35, 0.065, [0, 0, 0.09], [Math.PI / 2, 0, 0], 5, 12);
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 8;
    addBox(stone, [0.08, radius * 1.9, 0.12], [0, 0, 0.08], [0, 0, a], 0);
  }
  addCyl(glass, radius * 0.94, radius * 0.94, 0.06, [0, 0, 0], [Math.PI / 2, 0, 0], 16);
  return { stone: merge(stone), glass: merge(glass) };
}

// Stepped buttress against a wall (faces +Z locally)
function addButtress(greyArr, lightArr, pos, rotY, h, baseD, w) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const h1 = h * 0.48;
  const h2 = h * 0.36;
  const ww = w || 0.85;
  const d1 = baseD || 1.1;
  const d2 = d1 * 0.68;
  addBox(greyArr, [ww, h1, d1], [pos[0] + s * (d1 / 2), pos[1] + h1 / 2, pos[2] + c * (d1 / 2)], [0, rotY, 0], 0);
  addBox(lightArr, [ww + 0.12, 0.18, d1 + 0.12], [pos[0] + s * (d1 / 2), pos[1] + h1 + 0.09, pos[2] + c * (d1 / 2)], [0, rotY, 0], 0);
  addBox(greyArr, [ww * 0.86, h2, d2], [pos[0] + s * (d2 / 2), pos[1] + h1 + 0.18 + h2 / 2, pos[2] + c * (d2 / 2)], [0, rotY, 0], 0);
  addBox(
    lightArr,
    [ww * 0.92, 0.20, d2 + 0.20],
    [pos[0] + s * (d2 / 2), pos[1] + h1 + 0.18 + h2 + 0.08, pos[2] + c * (d2 / 2)],
    [0.32, rotY, 0],
    0
  );
}

// Build a single round tower (corner or gatehouse)
function buildRoundTower(name, x, z, radius, height, roofH, hasPennant, pennantAngle, isGatehouse) {
  const shaftGrey = [];
  const trimLight = [];
  const darkIron = [];
  const glassParts = [];
  const slateParts = [];

  const shaftProf = [
    [radius + 0.55, 0],
    [radius + 0.55, 0.65],
    [radius + 0.25, 2.2],
    [radius, 2.45],
    [radius, height - 0.5],
    [radius + 0.34, height + 0.1],
    [radius + 0.34, height + 0.35],
    [radius - 0.3, height + 0.35],
    [0, height + 0.35],
  ];
  shaftGrey.push(lathe({ profile: shaftProf, segments: 24 }));

  // Limestone string course bands + plinth cap
  addCyl(trimLight, radius + 0.32, radius + 0.38, 0.28, [0, 2.38, 0], [0, 0, 0], 24);
  addCyl(trimLight, radius + 0.16, radius + 0.16, 0.24, [0, height * 0.48, 0], [0, 0, 0], 24);
  addCyl(trimLight, radius + 0.40, radius + 0.36, 0.22, [0, height + 0.25, 0], [0, 0, 0], 24);

  // Corbelled crenellated crown ring
  const crown = makeTowerCrown(radius, isGatehouse ? 12 : 14, height - 0.65, height + 0.32, 0.72, 0.92, 0.46);
  trimLight.push(crown.corbels);
  shaftGrey.push(crown.merlons);
  trimLight.push(crown.caps);

  // Conical slate roof with slight overhang & eave skirt
  const roofBaseR = radius + 0.52;
  const roofY = height + 0.32;
  addCone(slateParts, roofBaseR, roofH, [0, roofY + roofH / 2, 0], [0, 0, 0], 24);
  addCyl(slateParts, roofBaseR - 0.12, roofBaseR + 0.14, 0.26, [0, roofY + 0.08, 0], [0, 0, 0], 24);
  const ribs = makeConeRoofRibs(roofBaseR + 0.04, roofH, 8, 0.055);
  slateParts.push(transformGeometry(ribs, { pos: [0, roofY, 0] }));

  // Iron finial + ball (and optional flagpole + pennant)
  const apexY = roofY + roofH;
  addSphere(darkIron, 0.20, [0, apexY + 0.05, 0], 8, 6);
  addCyl(darkIron, 0.035, 0.06, hasPennant ? 2.8 : 1.55, [0, apexY + (hasPennant ? 1.4 : 0.78), 0], [0, 0, 0], 8);
  addCone(darkIron, 0.085, 0.32, [0, apexY + (hasPennant ? 2.85 : 1.62), 0], [0, 0, 0], 8);

  // Arrow slits staggered around outward angles
  const slitAngles = [0, 0.95, -0.95, Math.PI * 0.65, -Math.PI * 0.65];
  for (let i = 0; i < slitAngles.length; i++) {
    const a = slitAngles[i];
    const sy = 4.6 + (i % 3) * 2.35;
    addArrowSlit(
      trimLight,
      darkIron,
      [(radius + 0.02) * Math.sin(a), sy, (radius + 0.02) * Math.cos(a)],
      a,
      1.25
    );
  }

  // Upper arched watch window facing front-outward
  const winAngle = Math.atan2(x, z);
  addArchedWindow(
    trimLight,
    glassParts,
    darkIron,
    [(radius + 0.02) * Math.sin(winAngle), height - 2.3, (radius + 0.02) * Math.cos(winAngle)],
    winAngle,
    0.85,
    1.35
  );

  const children = [
    part(name + "_shaft", merge(shaftGrey), "stoneGrey"),
    part(name + "_trim", merge(trimLight), "stoneLight"),
    part(name + "_roof", merge(slateParts), "slateRoof"),
    part(name + "_iron", merge(darkIron), "iron"),
    part(name + "_glass", merge(glassParts), "windowGlass"),
  ];

  if (hasPennant) {
    children.push(
      part(name + "_pennant", makePennant(2.6, 0.85), "bannerRed", {
        pos: [0, apexY + 2.32, 0],
        rot: [0, pennantAngle || 0, 0],
      })
    );
  }

  return group(name, children, { pos: [x, 0, z] });
}

// Torch sconce with iron bracket + emissive flame cone
function addWallTorch(ironArr, flameArr, pos, rotY) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  addBox(ironArr, [0.16, 0.34, 0.06], pos, [0, rotY, 0], 0);
  addCyl(
    ironArr,
    0.04,
    0.028,
    0.65,
    [pos[0] + s * 0.24, pos[1] + 0.14, pos[2] + c * 0.24],
    [0.36 * c, 0, -0.36 * s],
    6
  );
  addCyl(
    ironArr,
    0.11,
    0.065,
    0.16,
    [pos[0] + s * 0.35, pos[1] + 0.42, pos[2] + c * 0.35],
    [0, rotY, 0],
    8
  );
  addCone(
    flameArr,
    0.11,
    0.38,
    [pos[0] + s * 0.35, pos[1] + 0.66, pos[2] + c * 0.35],
    [0, rotY, 0],
    8
  );
}

// Torch brazier for courtyard
function addBrazier(ironArr, flameArr, pos) {
  addCyl(ironArr, 0.24, 0.32, 0.12, [pos[0], pos[1] + 0.06, pos[2]], [0, 0, 0], 8);
  addCyl(ironArr, 0.08, 0.11, 0.82, [pos[0], pos[1] + 0.50, pos[2]], [0, 0, 0], 8);
  addCyl(ironArr, 0.42, 0.22, 0.28, [pos[0], pos[1] + 1.02, pos[2]], [0, 0, 0], 8);
  addTorus(ironArr, 0.42, 0.04, [pos[0], pos[1] + 1.15, pos[2]], [0, 0, 0], 5, 10);
  addCone(flameArr, 0.26, 0.56, [pos[0], pos[1] + 1.38, pos[2]], [0, 0, 0], 8);
  addCone(flameArr, 0.14, 0.42, [pos[0] + 0.1, pos[1] + 1.32, pos[2] - 0.08], [0.15, 0, -0.1], 6);
}

export default defineAsset({
  name: "grand_castle",
  title: "Grand Medieval Royal Castle",
  description:
    "Showcase-grade grand medieval royal castle with outer dry moat, twin-towered gatehouse, drawbridge, curtain walls, four corner towers, great keep with hollow interior, great hall, chapel, and detailed courtyard.",
  units: "meters",
  background: "#141a20",
  palette: {
    stoneGrey: { color: "#7b766c", roughness: 0.88, metallic: 0.0, texture: "stone" },
    stoneLight: { color: "#9f9888", roughness: 0.84, metallic: 0.0, texture: "stone" },
    slateRoof: { color: "#2f353c", roughness: 0.60, metallic: 0.03, texture: "concrete" },
    oakWood: { color: "#56381f", roughness: 0.78, metallic: 0.0, texture: "wood" },
    iron: { color: "#1c1f23", roughness: 0.46, metallic: 0.86, texture: "metal" },
    bannerRed: { color: "#8c241d", roughness: 0.90, metallic: 0.0, texture: "fabric" },
    windowGlass: { color: "#22313f", roughness: 0.08, metallic: 0.05, alpha: 0.35, doubleSided: true },
    torchFlame: { color: "#ffd9a0", roughness: 0.30, metallic: 0.0, emissive: "#ffb45a", emissiveStrength: 1.2 },
  },
  budget: { triangles: 100000, bytes: 6800000, parts: 340 },
  views: {
    hero: { eye: [51, 25, 60], target: [0, 12.5, 0.5], fov: 36 },
    front: { eye: [0, 13, 74], target: [0, 13, 0], fov: 34 },
    gate: { eye: [8, 5, 27], target: [0, 5.4, 13], fov: 38 },
  },
  build: () => {
    // ── 1. SITE, PLINTH & DRY MOAT ──────────────────────────────────────────
    const siteGrey = [];
    const siteLight = [];
    const siteMoatDark = [];

    addBox(siteGrey, [35.6, 0.36, 26.8], [0, 0.18, 0], [0, 0, 0], 0.03);
    addBox(siteLight, [36.8, 0.20, 28.0], [0, 0.10, 0], [0, 0, 0], 0.02);
    addBox(siteLight, [39.6, 0.28, 34.4], [0, 0.14, 1.8], [0, 0, 0], 0.02);

    // Dry moat floor channel across front (z = +13 to +17.5)
    addBox(siteMoatDark, [38.2, 0.18, 4.4], [0, 0.09, 15.6], [0, 0, 0], 0);
    addBox(siteGrey, [34.4, 1.35, 1.6], [0, 0.68, 13.7], [0.22, 0, 0], 0);
    // Outer stone retaining parapet wall framing the moat
    addBox(siteGrey, [15.4, 1.25, 0.9], [-11.7, 0.625, 18.2], [0, 0, 0], 0);
    addBox(siteLight, [15.6, 0.24, 1.1], [-11.7, 1.35, 18.2], [0, 0, 0], 0);
    addBox(siteGrey, [15.4, 1.25, 0.9], [11.7, 0.625, 18.2], [0, 0, 0], 0);
    addBox(siteLight, [15.6, 0.24, 1.1], [11.7, 1.35, 18.2], [0, 0, 0], 0);
    addBox(siteGrey, [0.9, 1.25, 33.4], [-19.4, 0.625, 1.8], [0, 0, 0], 0);
    addBox(siteLight, [1.1, 0.24, 33.6], [-19.4, 1.35, 1.8], [0, 0, 0], 0);
    addBox(siteGrey, [0.9, 1.25, 33.4], [19.4, 0.625, 1.8], [0, 0, 0], 0);
    addBox(siteLight, [1.1, 0.24, 33.6], [19.4, 1.35, 1.8], [0, 0, 0], 0);
    addBox(siteGrey, [39.6, 1.10, 0.9], [0, 0.55, -14.8], [0, 0, 0], 0);
    addBox(siteLight, [39.8, 0.22, 1.1], [0, 1.20, -14.8], [0, 0, 0], 0);

    // Front approach stone steps leading up to drawbridge outer bank
    for (let i = 0; i < 4; i++) {
      addBox(siteLight, [4.6, 0.26, 0.42], [0, i * 0.26 + 0.13, 18.95 - i * 0.38], [0, 0, 0], 0);
    }
    // Flanking stone abutment piers at outer edge of drawbridge
    addBox(siteGrey, [1.1, 1.55, 1.5], [-2.85, 0.775, 17.85], [0, 0, 0], 0);
    addBox(siteLight, [1.28, 0.22, 1.68], [-2.85, 1.62, 17.85], [0, 0, 0], 0);
    addBox(siteGrey, [1.1, 1.55, 1.5], [2.85, 0.775, 17.85], [0, 0, 0], 0);
    addBox(siteLight, [1.28, 0.22, 1.68], [2.85, 1.62, 17.85], [0, 0, 0], 0);
    addBox(siteLight, [4.6, 0.36, 1.35], [0, 1.05, 17.55], [0, 0, 0], 0);

    // Inner courtyard stone paving slab at y = 0.37
    addBox(siteLight, [30.2, 0.08, 22.2], [0, 0.37, 0], [0, 0, 0], 0);
    for (let i = 0; i < 6; i++) {
      addBox(
        siteGrey,
        [2.6 + (i % 2) * 0.3, 0.035, 1.15],
        [(i % 2 === 0 ? -0.1 : 0.1), 0.41, 10.6 - i * 1.45],
        [0, (i % 2 === 0 ? 0.02 : -0.02), 0],
        0
      );
    }

    const siteGroup = group("site_and_moat", [
      part("site_grey_masonry", merge(siteGrey), "stoneGrey"),
      part("site_light_trim", merge(siteLight), "stoneLight"),
      part("site_moat_floor", merge(siteMoatDark), "iron"),
    ]);

    // ── 2. OUTER CURTAIN WALL CIRCUIT ───────────────────────────────────────
    const wallGrey = [];
    const wallLight = [];
    const wallIron = [];
    const wallOak = [];

    const wH = 8.5;
    const wT = 2.4;

    function addCurtainSection(cx, cz, len, rotY, nBut, nSlits) {
      const c = Math.cos(rotY);
      const s = Math.sin(rotY);
      addBox(wallGrey, [len, wH, wT], [cx, wH / 2, cz], [0, rotY, 0], 0);
      addBox(wallGrey, [len + 0.1, 1.8, wT + 0.45], [cx, 0.9, cz], [0, rotY, 0], 0);
      addBox(wallLight, [len + 0.08, 0.22, wT + 0.22], [cx, 3.0, cz], [0, rotY, 0], 0);
      addBox(wallLight, [len + 0.08, 0.22, wT + 0.22], [cx, 6.5, cz], [0, rotY, 0], 0);
      addBox(wallLight, [len, 0.18, wT + 0.14], [cx, wH + 0.09, cz], [0, rotY, 0], 0);
      addBox(wallGrey, [len, 0.55, 0.35], [cx - s * (wT / 2 - 0.18), wH + 0.42, cz - c * (wT / 2 - 0.18)], [0, rotY, 0], 0);
      const mr = makeMerlonRow(
        len - 0.4,
        0.92,
        0.95,
        0.48,
        0.62,
        wH + 0.18,
        [cx + s * (wT / 2 - 0.24), 0, cz + c * (wT / 2 - 0.24)],
        [0, rotY, 0]
      );
      wallGrey.push(mr.body);
      wallLight.push(mr.cap);

      if (nBut > 0) {
        const span = len - 2.6;
        for (let i = 0; i < nBut; i++) {
          const offset = nBut === 1 ? 0 : -span / 2 + (i * span) / (nBut - 1);
          const bx = cx + c * offset + s * (wT / 2);
          const bz = cz - s * offset + c * (wT / 2);
          addButtress(wallGrey, wallLight, [bx, 0, bz], rotY, wH - 1.1, 0.95, 0.85);
        }
      }

      if (nSlits > 0) {
        const span = len - 3.6;
        for (let i = 0; i < nSlits; i++) {
          const offset = nSlits === 1 ? 0 : -span / 2 + (i * span) / (nSlits - 1);
          const sx = cx + c * offset + s * (wT / 2 + 0.03);
          const sz = cz - s * offset + c * (wT / 2 + 0.03);
          addArrowSlit(wallLight, wallIron, [sx, 5.2, sz], rotY, 1.3);
        }
      }
    }

    addCurtainSection(-9.75, 11.5, 9.6, 0, 2, 2);
    addCurtainSection(9.75, 11.5, 9.6, 0, 2, 2);
    addCurtainSection(0, -11.5, 27.6, Math.PI, 4, 4);
    addCurtainSection(-15.5, 0, 19.6, -Math.PI / 2, 3, 3);
    addCurtainSection(15.5, 0, 19.6, Math.PI / 2, 3, 3);

    // Rear postern gate on back wall
    addBox(wallLight, [2.1, 2.9, 0.45], [0, 1.65, -12.75], [0, Math.PI, 0], 0);
    addBox(wallOak, [1.55, 2.45, 0.16], [0, 1.55, -12.88], [0, Math.PI, 0], 0);
    addBox(wallIron, [1.45, 0.12, 0.20], [0, 1.05, -12.92], [0, Math.PI, 0], 0);
    addBox(wallIron, [1.45, 0.12, 0.20], [0, 2.15, -12.92], [0, Math.PI, 0], 0);

    const curtainGroup = group("curtain_walls", [
      part("curtain_stone_grey", merge(wallGrey), "stoneGrey"),
      part("curtain_stone_light", merge(wallLight), "stoneLight"),
      part("curtain_iron_details", merge(wallIron), "iron"),
      part("curtain_postern_oak", merge(wallOak), "oakWood"),
    ]);

    // ── 3. FOUR ROUND CORNER TOWERS ─────────────────────────────────────────
    const towersGroup = group("corner_towers", [
      buildRoundTower("tower_fl", -15.5, 11.5, 2.6, 15.0, 4.5, false, 0, false),
      buildRoundTower("tower_fr", 15.5, 11.5, 2.6, 15.0, 4.5, true, -0.35, false),
      buildRoundTower("tower_bl", -15.5, -11.5, 2.6, 15.0, 4.5, false, 0, false),
      buildRoundTower("tower_br", 15.5, -11.5, 2.6, 15.0, 4.5, false, 0, false),
    ]);

    // ── 4. TWIN-TOWERED FRONT GATEHOUSE, ARCH, DOORS & DRAWBRIDGE ───────────
    const ghGrey = [];
    const ghLight = [];
    const ghOak = [];
    const ghIron = [];
    const ghBanner = [];
    const ghFlame = [];

    addBox(ghGrey, [1.4, 9.8, 3.0], [-2.1, 4.9, 12.0], [0, 0, 0], 0);
    addBox(ghGrey, [1.4, 9.8, 3.0], [2.1, 4.9, 12.0], [0, 0, 0], 0);
    addBox(ghGrey, [5.6, 5.4, 3.0], [0, 7.1, 12.0], [0, 0, 0], 0);
    addBox(ghLight, [3.0, 0.38, 3.4], [0, 0.19, 12.0], [0, 0, 0], 0);
    addBox(ghIron, [2.95, 0.16, 2.95], [0, 4.35, 12.0], [0, 0, 0], 0);

    addBox(ghLight, [5.8, 0.24, 3.25], [0, 9.15, 12.0], [0, 0, 0], 0);
    for (let i = -3; i <= 3; i++) {
      addBox(ghLight, [0.34, 0.48, 0.56], [i * 0.72, 9.48, 13.55], [0, 0, 0], 0);
    }
    const ghMerlons = makeMerlonRow(4.8, 0.85, 0.92, 0.46, 0.52, 9.82, [0, 0, 13.38], [0, 0, 0]);
    ghGrey.push(ghMerlons.body);
    ghLight.push(ghMerlons.cap);

    // Semicircular gate arch voussoirs (11 rotated wedges + larger keystone)
    const archR = 1.52;
    const archY = 3.0;
    for (let i = 0; i < 11; i++) {
      const a = (Math.PI * (i + 0.5)) / 11;
      const isKey = i === 5;
      addBox(
        ghLight,
        [isKey ? 0.54 : 0.42, isKey ? 0.68 : 0.50, 0.44],
        [Math.cos(a) * (archR + 0.16), archY + Math.sin(a) * (archR + 0.16), 13.54],
        [0, 0, a - Math.PI / 2],
        0
      );
    }
    addQuoinColumn(ghLight, -1.62, 13.52, 0.4, 3.0, 0.52, 0.56, 0.36, 0.34, 0);
    addQuoinColumn(ghLight, 1.62, 13.52, 0.4, 3.0, 0.52, 0.56, 0.36, 0.34, 0);

    // Classic flat-top medieval heater shield plaque above the gate arch
    const shieldPts = [
      [-0.58, 0.56],
      [0.58, 0.56],
      [0.54, -0.05],
      [0.34, -0.45],
      [0, -0.78],
      [-0.34, -0.45],
      [-0.54, -0.05],
    ];
    ghIron.push(
      transformGeometry(extrude({ points: shieldPts, depth: 0.16 }), { pos: [0, 6.9, 13.55] })
    );
    ghBanner.push(
      transformGeometry(extrude({ points: shieldPts, depth: 0.12 }), { pos: [0, 6.9, 13.62], scale: 0.84 })
    );

    // Two flanking hanging red banners on short iron poles (hang downward clear of arch & shield)
    for (const sx of [-1.45, 1.45]) {
      addCyl(ghIron, 0.04, 0.04, 1.05, [sx, 8.45, 13.62], [0, 0, Math.PI / 2], 6);
      ghBanner.push(transformGeometry(makeHangingBanner(0.76, 2.35), { pos: [sx, 8.43, 13.64] }));
    }

    addWallTorch(ghIron, ghFlame, [-1.95, 3.3, 13.56], 0);
    addWallTorch(ghIron, ghFlame, [1.95, 3.3, 13.56], 0);

    // Raised iron portcullis grid inside arch
    const pcY = 2.65;
    for (let i = -2; i <= 2; i++) {
      addBox(ghIron, [0.10, 2.65, 0.10], [i * 0.52, pcY + 0.9, 12.92], [0, 0, 0], 0);
      addCone(ghIron, 0.08, 0.34, [i * 0.52, pcY - 0.55, 12.92], [Math.PI, 0, 0], 6);
    }
    for (let j = 0; j < 3; j++) {
      addBox(ghIron, [2.72, 0.11, 0.11], [0, pcY + 0.15 + j * 0.85, 12.92], [0, 0, 0], 0);
    }

    // Open oak double doors swung inward ~65 deg inside passage
    for (const side of [-1, 1]) {
      const doorAngle = side * 1.1;
      const dx = side * 1.15;
      addBox(ghOak, [1.32, 3.8, 0.14], [dx, 2.15, 11.85], [0, doorAngle, 0], 0);
      addBox(ghIron, [1.26, 0.13, 0.19], [dx, 1.15, 11.85], [0, doorAngle, 0], 0);
      addBox(ghIron, [1.26, 0.13, 0.19], [dx, 2.95, 11.85], [0, doorAngle, 0], 0);
      addTorus(ghIron, 0.14, 0.03, [dx - side * 0.35, 1.8, 11.95], [Math.PI / 2, doorAngle, 0], 5, 8);
    }

    // Lowered timber drawbridge (z = 13.0 to 17.2)
    const dbLen = 4.5;
    const dbZ = 15.15;
    const dbY = 0.82;
    const dbTilt = 0.18;
    for (let i = 0; i < 6; i++) {
      const pz = dbZ - dbLen / 2 + 0.36 + i * 0.72;
      const py = dbY - (pz - dbZ) * Math.sin(dbTilt);
      addBox(ghOak, [3.15, 0.18, 0.66], [0, py, pz], [dbTilt, 0, 0], 0);
    }
    for (const bx of [-1.62, 1.62]) {
      addBox(ghOak, [0.24, 0.28, dbLen + 0.15], [bx, dbY + 0.08, dbZ], [dbTilt, 0, 0], 0);
      addBox(ghIron, [0.28, 0.08, dbLen + 0.1], [bx, dbY + 0.22, dbZ], [dbTilt, 0, 0], 0);
    }
    for (const sx of [-1.62, 1.62]) {
      const chainPts = [];
      const nPts = 9;
      for (let i = 0; i < nPts; i++) {
        const t = i / (nPts - 1);
        const cz = 13.52 + t * 3.68;
        const cy = 4.72 - t * 4.05 - Math.sin(t * Math.PI) * 0.48;
        chainPts.push([sx, cy, cz]);
      }
      ghIron.push(tube({ points: chainPts, radius: 0.048, radialSegments: 6 }));
      const nLinks = 18;
      for (let i = 0; i < nLinks; i++) {
        const t = i / (nLinks - 1);
        const cz = 13.52 + t * 3.68;
        const cy = 4.72 - t * 4.05 - Math.sin(t * Math.PI) * 0.48;
        addTorus(ghIron, 0.095, 0.026, [sx, cy, cz], [0.65, i % 2 === 0 ? 0 : Math.PI / 2, 0], 5, 8);
      }
      addBox(ghIron, [0.28, 0.28, 0.26], [sx, 4.72, 13.52], [0, 0, 0], 0);
      addBox(ghIron, [0.24, 0.22, 0.24], [sx, 0.68, 17.18], [0, 0, 0], 0);
    }
    for (const wx of [-2.2, 2.2]) {
      addCyl(ghOak, 0.14, 0.16, 1.65, [wx, 1.2, 10.2], [0, 0, 0], 8);
      addCyl(ghIron, 0.17, 0.17, 0.12, [wx, 1.85, 10.2], [0, 0, 0], 8);
    }

    const gatehouseGroup = group("front_gatehouse", [
      buildRoundTower("gate_tower_l", -4.0, 12.2, 2.3, 16.0, 4.5, true, 0.22, true),
      buildRoundTower("gate_tower_r", 4.0, 12.2, 2.3, 16.0, 4.5, false, 0, true),
      part("gatehouse_stone_grey", merge(ghGrey), "stoneGrey"),
      part("gatehouse_stone_light", merge(ghLight), "stoneLight"),
      part("gatehouse_oak", merge(ghOak), "oakWood"),
      part("gatehouse_iron", merge(ghIron), "iron"),
      part("gatehouse_banners", merge(ghBanner), "bannerRed"),
      part("gatehouse_flames", merge(ghFlame), "torchFlame"),
    ]);

    // ── 5. CENTRAL GREAT KEEP (DONJON) — HOLLOW INTERIOR + EXTERIOR ─────────
    const kpGrey = [];
    const kpLight = [];
    const kpSlate = [];
    const kpOak = [];
    const kpIron = [];
    const kpGlass = [];
    const kpBanner = [];

    const kz = -2.0;
    const kw = 14.0;
    const kh = 21.0;
    const wt = 1.6;

    addBox(kpGrey, [kw + 1.0, 2.5, kw + 1.0], [0, 1.25, kz], [0, 0, 0], 0.03);
    addBox(kpLight, [kw + 1.16, 0.26, kw + 1.16], [0, 2.58, kz], [0, 0, 0], 0);
    addBox(kpLight, [kw - wt, 0.24, kw - wt], [0, 0.49, kz], [0, 0, 0], 0);

    // 4 hollow keep walls
    addBox(kpGrey, [kw, kh - 2.5, wt], [0, 2.5 + (kh - 2.5) / 2, kz - kw / 2 + wt / 2], [0, 0, 0], 0);
    addBox(kpGrey, [wt, kh - 2.5, kw], [-kw / 2 + wt / 2, 2.5 + (kh - 2.5) / 2, kz], [0, 0, 0], 0);
    addBox(kpGrey, [wt, kh - 2.5, kw], [kw / 2 - wt / 2, 2.5 + (kh - 2.5) / 2, kz], [0, 0, 0], 0);
    addBox(kpGrey, [5.6, kh - 2.5, wt], [-4.2, 2.5 + (kh - 2.5) / 2, kz + kw / 2 - wt / 2], [0, 0, 0], 0);
    addBox(kpGrey, [5.6, kh - 2.5, wt], [4.2, 2.5 + (kh - 2.5) / 2, kz + kw / 2 - wt / 2], [0, 0, 0], 0);
    addBox(kpGrey, [3.0, kh - 6.2, wt], [0, 6.2 + (kh - 6.2) / 2, kz + kw / 2 - wt / 2], [0, 0, 0], 0);

    // Keep interior furniture & mezzanine balcony
    addBox(kpOak, [kw - wt * 2, 0.35, 4.2], [0, 9.2, kz - kw / 2 + wt + 2.1], [0, 0, 0], 0);
    addBox(kpOak, [6.2, 0.22, 1.5], [0, 1.32, kz - 0.5], [0, 0, 0], 0);
    addBox(kpOak, [0.35, 0.85, 1.2], [-2.5, 0.88, kz - 0.5], [0, 0, 0], 0);
    addBox(kpOak, [0.35, 0.85, 1.2], [2.5, 0.88, kz - 0.5], [0, 0, 0], 0);
    addBox(kpOak, [5.8, 0.14, 0.45], [0, 0.92, kz + 0.65], [0, 0, 0], 0);
    addBox(kpOak, [5.8, 0.14, 0.45], [0, 0.92, kz - 1.65], [0, 0, 0], 0);
    addBox(kpLight, [3.6, 4.2, 1.2], [0, 2.5, kz - kw / 2 + wt + 0.5], [0, 0, 0], 0);
    addBox(kpIron, [2.2, 2.1, 0.8], [0, 1.5, kz - kw / 2 + wt + 0.8], [0, 0, 0], 0);

    // Keep exterior string courses & corner quoins
    addBox(kpLight, [kw + 0.32, 0.28, kw + 0.32], [0, 10.6, kz], [0, 0, 0], 0);
    addBox(kpLight, [kw + 0.32, 0.28, kw + 0.32], [0, 16.5, kz], [0, 0, 0], 0);
    addBox(kpLight, [kw + 0.46, 0.32, kw + 0.46], [0, kh - 0.1, kz], [0, 0, 0], 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addQuoinColumn(kpLight, sx * (kw / 2 - 0.05), kz + sz * (kw / 2 - 0.05), 2.7, 20.6, 0.78, 0.72, 0.44, 0.72, 0);
      }
    }

    for (const side of [0, 1, 2, 3]) {
      const a = side * (Math.PI / 2);
      const mr = makeMerlonRow(
        kw - 3.6,
        0.95,
        1.05,
        0.52,
        0.65,
        kh + 0.06,
        [Math.sin(a) * (kw / 2 - 0.28), 0, kz + Math.cos(a) * (kw / 2 - 0.28)],
        [0, a, 0]
      );
      kpGrey.push(mr.body);
      kpLight.push(mr.cap);
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tx = sx * (kw / 2);
        const tz = kz + sz * (kw / 2);
        addCyl(kpGrey, 1.5, 1.5, 14.0, [tx, 18.0, tz], [0, 0, 0], 16);
        addCyl(kpLight, 1.72, 1.52, 0.45, [tx, 11.2, tz], [0, 0, 0], 16);
        addCyl(kpLight, 1.66, 1.56, 0.35, [tx, 24.85, tz], [0, 0, 0], 16);
        const tCrown = makeTowerCrown(1.5, 8, 24.1, 24.95, 0.56, 0.72, 0.36);
        kpLight.push(tCrown.corbels);
        kpGrey.push(tCrown.merlons);
        kpLight.push(tCrown.caps);
        addCone(kpSlate, 1.88, 3.0, [tx, 26.45, tz], [0, 0, 0], 16);
        kpSlate.push(transformGeometry(makeConeRoofRibs(1.9, 3.0, 6, 0.045), { pos: [tx, 24.95, tz] }));
        addSphere(kpIron, 0.14, [tx, 27.98, tz], 8, 6);
        addCyl(kpIron, 0.025, 0.045, 1.15, [tx, 28.55, tz], [0, 0, 0], 6);
      }
    }

    kpSlate.push(
      transformGeometry(cone({ radius: 9.2, height: 8.2, segments: 4 }), {
        pos: [0, 25.1, kz],
        rot: [0, Math.PI / 4, 0],
      })
    );
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * TAU) / 4;
      kpSlate.push(
        tube({
          points: [
            [9.1 * Math.sin(a), 21.1, kz + 9.1 * Math.cos(a)],
            [0.1 * Math.sin(a), 29.15, kz + 0.1 * Math.cos(a)],
          ],
          radius: 0.14,
          radialSegments: 5,
        })
      );
    }
    for (const dx of [-2.4, 2.4]) {
      addBox(kpLight, [1.35, 1.55, 1.6], [dx, 24.4, kz + 3.8], [0, 0, 0], 0);
      addBox(kpGlass, [0.72, 0.92, 0.12], [dx, 24.3, kz + 4.58], [0, 0, 0], 0);
      addCone(kpSlate, 1.05, 0.95, [dx, 25.65, kz + 3.8], [0, Math.PI / 4, 0], 4);
    }
    addSphere(kpIron, 0.28, [0, 29.25, kz], 8, 6);
    addCyl(kpIron, 0.04, 0.07, 4.2, [0, 31.35, kz], [0, 0, 0], 8);
    addCone(kpIron, 0.11, 0.35, [0, 33.5, kz], [0, 0, 0], 8);
    kpBanner.push(transformGeometry(makePennant(3.6, 1.25), { pos: [0, 32.7, kz], rot: [0, -0.25, 0] }));

    for (const wy of [12.8, 17.8]) {
      for (const wx of [-3.6, 0, 3.6]) {
        addArchedWindow(kpLight, kpGlass, kpIron, [wx, wy, kz + kw / 2 + 0.02], 0, 1.55, 2.45);
      }
    }
    for (const sx of [-1, 1]) {
      for (const wy of [12.8, 17.8]) {
        addArchedWindow(kpLight, kpGlass, kpIron, [sx * (kw / 2 + 0.02), wy, kz], sx * Math.PI / 2, 1.45, 2.3);
      }
    }
    // 2 prominent red banners between front window rows (shifted slightly higher for hero sightline)
    for (const bx of [-1.8, 1.8]) {
      addCyl(kpIron, 0.04, 0.04, 1.15, [bx, 16.9, kz + kw / 2 + 0.24], [0, 0, Math.PI / 2], 6);
      kpBanner.push(transformGeometry(makeHangingBanner(0.9, 2.9), { pos: [bx, 16.85, kz + kw / 2 + 0.28] }));
    }

    // Great arched oak door on courtyard front + stone surround + iron straps
    addBox(kpLight, [3.1, 3.85, 0.42], [0, 4.45, kz + kw / 2 + 0.14], [0, 0, 0], 0);
    addBox(kpOak, [2.35, 3.35, 0.18], [0, 4.25, kz + kw / 2 + 0.22], [0, 0, 0], 0);
    for (const hy of [3.2, 4.4, 5.4]) {
      addBox(kpIron, [2.25, 0.13, 0.22], [0, hy, kz + kw / 2 + 0.26], [0, 0, 0], 0);
    }

    // Exterior stone grand staircase
    for (let i = 0; i < 10; i++) {
      addBox(
        kpLight,
        [2.25, 0.28, 0.48],
        [4.2, 0.55 + i * 0.24, kz + kw / 2 + 1.15 + (9 - i) * 0.42],
        [0, 0, 0],
        0
      );
      addBox(
        kpGrey,
        [2.25, 0.24 + i * 0.24, 0.48],
        [4.2, (0.24 + i * 0.24) / 2 + 0.35, kz + kw / 2 + 1.15 + (9 - i) * 0.42],
        [0, 0, 0],
        0
      );
    }
    addBox(kpGrey, [3.8, 2.3, 2.1], [2.4, 1.5, kz + kw / 2 + 1.05], [0, 0, 0], 0);
    addBox(kpLight, [4.0, 0.24, 2.25], [2.4, 2.72, kz + kw / 2 + 1.05], [0, 0, 0], 0);
    addBox(kpGrey, [0.38, 1.05, 4.4], [5.45, 2.2, kz + kw / 2 + 2.8], [0.46, 0, 0], 0);

    const keepGroup = group("great_keep", [
      part("keep_stone_grey", merge(kpGrey), "stoneGrey"),
      part("keep_stone_light", merge(kpLight), "stoneLight"),
      part("keep_slate_roof", merge(kpSlate), "slateRoof"),
      part("keep_oak", merge(kpOak), "oakWood"),
      part("keep_iron", merge(kpIron), "iron"),
      part("keep_glass", merge(kpGlass), "windowGlass"),
      part("keep_banners", merge(kpBanner), "bannerRed"),
    ]);

    // ── 6. GREAT HALL (LEFT INNER SIDE, HOLLOW INTERIOR) ────────────────────
    const hlGrey = [];
    const hlLight = [];
    const hlSlate = [];
    const hlOak = [];
    const hlIron = [];
    const hlGlass = [];

    const hx = -10.5;
    const hz = -3.0;
    const hw = 6.0;
    const hd = 11.2;
    const hh = 7.8;

    addBox(hlGrey, [hw, hh, 0.85], [hx, hh / 2, hz - hd / 2 + 0.425], [0, 0, 0], 0);
    addBox(hlGrey, [hw, hh, 0.85], [hx, hh / 2, hz + hd / 2 - 0.425], [0, 0, 0], 0);
    addBox(hlGrey, [0.85, hh, hd], [hx - hw / 2 + 0.425, hh / 2, hz], [0, 0, 0], 0);
    addBox(hlGrey, [0.85, hh, hd], [hx + hw / 2 - 0.425, hh / 2, hz], [0, 0, 0], 0);
    addBox(hlOak, [hw - 1.7, 0.14, hd - 1.7], [hx, 0.45, hz], [0, 0, 0], 0);
    addBox(hlOak, [1.4, 0.18, 5.6], [hx, 1.25, hz], [0, 0, 0], 0);

    const gablePts = [
      [-hw / 2, 0],
      [hw / 2, 0],
      [0, 4.8],
    ];
    hlLight.push(
      transformGeometry(extrude({ points: gablePts, depth: 0.72 }), { pos: [hx, hh, hz + hd / 2 - 0.36] })
    );
    hlLight.push(
      transformGeometry(extrude({ points: gablePts, depth: 0.72 }), { pos: [hx, hh, hz - hd / 2 + 0.36] })
    );

    const roofSlopePts = [
      [-hw / 2 - 0.45, -0.15],
      [hw / 2 + 0.45, -0.15],
      [0, 5.0],
    ];
    hlSlate.push(
      transformGeometry(extrude({ points: roofSlopePts, depth: hd + 0.8 }), { pos: [hx, hh, hz] })
    );
    addBox(hlSlate, [0.42, 0.38, hd + 0.9], [hx, hh + 5.02, hz], [0, 0, 0], 0);
    for (let i = -1; i <= 1; i++) {
      addBox(hlSlate, [hw + 1.0, 0.18, 0.22], [hx, hh + 2.45, hz + i * 3.1], [0, 0, 0], 0);
    }

    for (const cz of [hz - hd / 2 + 0.65, hz + hd / 2 - 0.65]) {
      addBox(hlGrey, [1.15, 2.3, 0.95], [hx, hh + 4.8, cz], [0, 0, 0], 0);
      addBox(hlLight, [1.38, 0.28, 1.18], [hx, hh + 6.05, cz], [0, 0, 0], 0);
    }

    for (let i = 0; i < 4; i++) {
      addButtress(hlGrey, hlLight, [hx + hw / 2, 0.35, hz - 4.0 + i * 2.65], Math.PI / 2, 6.2, 0.72, 0.65);
    }
    for (const wz of [hz - 2.6, hz, hz + 2.6]) {
      addArchedWindow(hlLight, hlGlass, hlIron, [hx + hw / 2 + 0.04, 4.2, wz], Math.PI / 2, 1.25, 2.8);
    }
    const hRose = makeRoseWindow(0.82);
    hlLight.push(transformGeometry(hRose.stone, { pos: [hx, hh + 2.0, hz + hd / 2 + 0.04] }));
    hlGlass.push(transformGeometry(hRose.glass, { pos: [hx, hh + 2.0, hz + hd / 2 + 0.02] }));
    addBox(hlLight, [2.2, 3.1, 0.32], [hx, 1.95, hz + hd / 2 + 0.05], [0, 0, 0], 0);
    addBox(hlOak, [1.65, 2.75, 0.14], [hx, 1.8, hz + hd / 2 + 0.10], [0, 0, 0], 0);
    addBox(hlIron, [1.55, 0.12, 0.18], [hx, 1.25, hz + hd / 2 + 0.14], [0, 0, 0], 0);
    addBox(hlIron, [1.55, 0.12, 0.18], [hx, 2.35, hz + hd / 2 + 0.14], [0, 0, 0], 0);

    const hallGroup = group("great_hall", [
      part("hall_stone_grey", merge(hlGrey), "stoneGrey"),
      part("hall_stone_light", merge(hlLight), "stoneLight"),
      part("hall_slate_roof", merge(hlSlate), "slateRoof"),
      part("hall_oak", merge(hlOak), "oakWood"),
      part("hall_iron", merge(hlIron), "iron"),
      part("hall_glass", merge(hlGlass), "windowGlass"),
    ]);

    // ── 7. CHAPEL (RIGHT INNER SIDE, BELL-COTE & ROSE WINDOW) ───────────────
    const cpGrey = [];
    const cpLight = [];
    const cpSlate = [];
    const cpOak = [];
    const cpIron = [];
    const cpGlass = [];

    const cx = 10.2;
    const cz = -2.0;
    const cw = 5.5;
    const cd = 6.6;
    const ch = 7.2;

    addBox(cpGrey, [cw, ch, 0.72], [cx, ch / 2, cz - cd / 2 + 0.36], [0, 0, 0], 0);
    addBox(cpGrey, [cw, ch, 0.72], [cx, ch / 2, cz + cd / 2 - 0.36], [0, 0, 0], 0);
    addBox(cpGrey, [0.72, ch, cd], [cx - cw / 2 + 0.36, ch / 2, cz], [0, 0, 0], 0);
    addBox(cpGrey, [0.72, ch, cd], [cx + cw / 2 - 0.36, ch / 2, cz], [0, 0, 0], 0);
    addBox(cpLight, [2.1, 1.0, 0.9], [cx, 0.88, cz - cd / 2 + 1.4], [0, 0, 0], 0);
    addBox(cpOak, [3.2, 0.65, 0.48], [cx, 0.72, cz + 0.2], [0, 0, 0], 0);
    addBox(cpOak, [3.2, 0.65, 0.48], [cx, 0.72, cz + 1.2], [0, 0, 0], 0);

    const cpGable = [
      [-cw / 2, 0],
      [cw / 2, 0],
      [0, 4.0],
    ];
    cpLight.push(
      transformGeometry(extrude({ points: cpGable, depth: 0.65 }), { pos: [cx, ch, cz + cd / 2 - 0.32] })
    );
    cpLight.push(
      transformGeometry(extrude({ points: cpGable, depth: 0.65 }), { pos: [cx, ch, cz - cd / 2 + 0.32] })
    );
    const cpRoof = [
      [-cw / 2 - 0.4, -0.14],
      [cw / 2 + 0.4, -0.14],
      [0, 4.2],
    ];
    cpSlate.push(
      transformGeometry(extrude({ points: cpRoof, depth: cd + 0.7 }), { pos: [cx, ch, cz] })
    );
    addBox(cpSlate, [0.36, 0.32, cd + 0.8], [cx, ch + 4.2, cz], [0, 0, 0], 0);

    // Prominent stone bell-cote rising cleanly above the courtyard wall
    addBox(cpLight, [0.38, 2.0, 0.58], [cx - 0.58, ch + 4.65, cz + cd / 2 - 0.32], [0, 0, 0], 0);
    addBox(cpLight, [0.38, 2.0, 0.58], [cx + 0.58, ch + 4.65, cz + cd / 2 - 0.32], [0, 0, 0], 0);
    addCone(cpLight, 1.12, 0.92, [cx, ch + 6.08, cz + cd / 2 - 0.32], [0, Math.PI / 4, 0], 4);
    addCyl(cpIron, 0.12, 0.34, 0.55, [cx, ch + 4.75, cz + cd / 2 - 0.32], [0, 0, 0], 8);
    addBox(cpIron, [0.08, 0.95, 0.08], [cx, ch + 6.82, cz + cd / 2 - 0.32], [0, 0, 0], 0);
    addBox(cpIron, [0.58, 0.08, 0.08], [cx, ch + 7.0, cz + cd / 2 - 0.32], [0, 0, 0], 0);

    const cRose = makeRoseWindow(0.92);
    cpLight.push(transformGeometry(cRose.stone, { pos: [cx, 5.45, cz + cd / 2 + 0.06] }));
    cpGlass.push(transformGeometry(cRose.glass, { pos: [cx, 5.45, cz + cd / 2 + 0.03] }));
    addBox(cpLight, [2.05, 2.9, 0.30], [cx, 1.85, cz + cd / 2 + 0.06], [0, 0, 0], 0);
    addBox(cpOak, [1.5, 2.55, 0.14], [cx, 1.7, cz + cd / 2 + 0.10], [0, 0, 0], 0);
    addBox(cpIron, [1.4, 0.11, 0.18], [cx, 1.25, cz + cd / 2 + 0.14], [0, 0, 0], 0);
    addBox(cpIron, [1.4, 0.11, 0.18], [cx, 2.25, cz + cd / 2 + 0.14], [0, 0, 0], 0);

    addArchedWindow(cpLight, cpGlass, cpIron, [cx - cw / 2 - 0.04, 3.8, cz - 1.3], -Math.PI / 2, 1.0, 2.2);
    addArchedWindow(cpLight, cpGlass, cpIron, [cx - cw / 2 - 0.04, 3.8, cz + 1.3], -Math.PI / 2, 1.0, 2.2);
    addButtress(cpGrey, cpLight, [cx - cw / 2, 0.35, cz], -Math.PI / 2, 5.6, 0.65, 0.6);

    const chapelGroup = group("chapel", [
      part("chapel_stone_grey", merge(cpGrey), "stoneGrey"),
      part("chapel_stone_light", merge(cpLight), "stoneLight"),
      part("chapel_slate_roof", merge(cpSlate), "slateRoof"),
      part("chapel_oak", merge(cpOak), "oakWood"),
      part("chapel_iron", merge(cpIron), "iron"),
      part("chapel_glass", merge(cpGlass), "windowGlass"),
    ]);

    // ── 8. COURTYARD LIFE (GROUNDED AT y = 0.41) ────────────────────────────
    const ctLight = [];
    const ctOak = [];
    const ctSlate = [];
    const ctIron = [];
    const ctFlame = [];
    const y0 = 0.41;

    const wx = 4.6;
    const wz = 6.2;
    const wellProf = [
      [0.98, 0],
      [0.98, 0.92],
      [1.08, 1.02],
      [1.08, 1.15],
      [0.72, 1.15],
      [0.72, 0.1],
    ];
    ctLight.push(transformGeometry(lathe({ profile: wellProf, segments: 14 }), { pos: [wx, y0, wz] }));
    addCyl(ctOak, 0.09, 0.1, 1.85, [wx - 0.85, y0 + 1.95, wz], [0, 0, 0], 6);
    addCyl(ctOak, 0.09, 0.1, 1.85, [wx + 0.85, y0 + 1.95, wz], [0, 0, 0], 6);
    addBox(ctOak, [1.8, 0.09, 0.09], [wx, y0 + 2.0, wz], [0, 0, 0], 0);
    const wRoof = [
      [-1.15, 0],
      [1.15, 0],
      [0, 0.92],
    ];
    ctSlate.push(transformGeometry(extrude({ points: wRoof, depth: 1.95 }), { pos: [wx, y0 + 2.8, wz] }));
    addCyl(ctIron, 0.18, 0.14, 0.34, [wx, y0 + 1.48, wz], [0, 0, 0], 8);
    addCyl(ctIron, 0.02, 0.02, 0.55, [wx, y0 + 1.82, wz], [0, 0, 0], 5);

    const hcx = 8.4;
    const hcz = 6.8;
    addBox(ctOak, [1.45, 0.16, 2.55], [hcx, y0 + 0.82, hcz], [0, -0.35, 0], 0);
    addBox(ctOak, [0.12, 0.52, 2.55], [hcx - 0.65, y0 + 1.12, hcz + 0.2], [0, -0.35, 0], 0);
    addBox(ctOak, [0.12, 0.52, 2.55], [hcx + 0.65, y0 + 1.12, hcz - 0.2], [0, -0.35, 0], 0);
    addSphere(ctLight, 0.72, [hcx, y0 + 1.25, hcz], 8, 6);
    for (const side of [-1, 1]) {
      const wheelX = hcx + side * 0.86;
      const wheelZ = hcz - side * 0.25;
      addTorus(ctOak, 0.62, 0.075, [wheelX, y0 + 0.64, wheelZ], [0, -0.35, Math.PI / 2], 6, 14);
      addTorus(ctIron, 0.68, 0.028, [wheelX, y0 + 0.64, wheelZ], [0, -0.35, Math.PI / 2], 5, 14);
      addCyl(ctIron, 0.12, 0.12, 0.22, [wheelX, y0 + 0.64, wheelZ], [0, -0.35, Math.PI / 2], 6);
      for (let sp = 0; sp < 4; sp++) {
        addBox(ctOak, [0.06, 1.18, 0.06], [wheelX, y0 + 0.64, wheelZ], [sp * (Math.PI / 4), -0.35, 0], 0);
      }
    }

    for (const bp of [[7.6, 2.0], [8.55, 2.25], [8.05, 1.2]]) {
      addCyl(ctOak, 0.34, 0.32, 0.96, [bp[0], y0 + 0.48, bp[1]], [0, 0, 0], 10);
      addTorus(ctIron, 0.34, 0.024, [bp[0], y0 + 0.22, bp[1]], [0, 0, 0], 5, 10);
      addTorus(ctIron, 0.35, 0.024, [bp[0], y0 + 0.74, bp[1]], [0, 0, 0], 5, 10);
    }

    for (const cp of [[-6.5, 4.2, 0.95], [-5.3, 4.5, 0.78], [-6.1, 3.2, 0.72], [-6.0, 4.35, 0.65]]) {
      const s = cp[2];
      const cy = cp[0] === -6.0 ? y0 + 0.95 + s / 2 : y0 + s / 2;
      addBox(ctOak, [s, s, s], [cp[0], cy, cp[1]], [0, cp[0] * 0.2, 0], 0);
      addBox(ctIron, [s + 0.04, 0.07, s + 0.04], [cp[0], cy - s * 0.35, cp[1]], [0, cp[0] * 0.2, 0], 0);
      addBox(ctIron, [s + 0.04, 0.07, s + 0.04], [cp[0], cy + s * 0.35, cp[1]], [0, cp[0] * 0.2, 0], 0);
    }

    const rx = -10.8;
    const rz = 5.4;
    addBox(ctOak, [0.12, 1.4, 0.12], [rx - 0.85, y0 + 0.7, rz], [0, 0, 0], 0);
    addBox(ctOak, [0.12, 1.4, 0.12], [rx + 0.85, y0 + 0.7, rz], [0, 0, 0], 0);
    addBox(ctOak, [1.85, 0.1, 0.12], [rx, y0 + 1.05, rz], [0, 0, 0], 0);
    for (let i = 0; i < 4; i++) {
      const sx = rx - 0.6 + i * 0.4;
      addCyl(ctOak, 0.028, 0.032, 2.25, [sx, y0 + 1.12, rz - 0.12], [0.16, 0, 0], 5);
      addCone(ctIron, 0.06, 0.28, [sx, y0 + 2.34, rz + 0.06], [0.16, 0, 0], 5);
    }

    addCyl(ctOak, 0.09, 0.11, 1.85, [-4.2, y0 + 0.92, 7.4], [0, 0, 0], 6);
    addBox(ctOak, [1.25, 0.1, 0.1], [-4.2, y0 + 1.38, 7.4], [0, 0.3, 0], 0);
    addCyl(ctLight, 0.26, 0.24, 0.72, [-4.2, y0 + 1.28, 7.4], [0, 0, 0], 8);

    addBox(ctOak, [1.1, 0.68, 0.65], [-2.8, y0 + 0.34, 6.0], [0, 0.2, 0], 0);
    addBox(ctIron, [1.14, 0.08, 0.69], [-2.8, y0 + 0.18, 6.0], [0, 0.2, 0], 0);
    addBox(ctIron, [1.14, 0.08, 0.69], [-2.8, y0 + 0.52, 6.0], [0, 0.2, 0], 0);

    for (let i = 0; i < 8; i++) {
      addBox(ctLight, [1.65, 0.35, 0.75], [-13.4, y0 + 0.18 + i * 0.92, 9.2 - i * 0.68], [0, 0, 0], 0);
    }
    for (const lx of [13.55, 14.15]) {
      addCyl(ctOak, 0.04, 0.045, 7.8, [lx, y0 + 3.85, 6.2], [0.22, 0, 0], 5);
    }
    for (let r = 0; r < 10; r++) {
      addBox(ctOak, [0.64, 0.05, 0.05], [13.85, y0 + 0.8 + r * 0.7, 5.42 + r * 0.155], [0, 0, 0], 0);
    }

    addBrazier(ctIron, ctFlame, [-3.4, y0, 6.6]);
    addBrazier(ctIron, ctFlame, [3.2, y0, 6.6]);

    const courtyardGroup = group("courtyard_props", [
      part("courtyard_stone_light", merge(ctLight), "stoneLight"),
      part("courtyard_oak", merge(ctOak), "oakWood"),
      part("courtyard_slate", merge(ctSlate), "slateRoof"),
      part("courtyard_iron", merge(ctIron), "iron"),
      part("courtyard_flames", merge(ctFlame), "torchFlame"),
    ]);

    return [
      group("root", [
        siteGroup,
        curtainGroup,
        towersGroup,
        gatehouseGroup,
        keepGroup,
        hallGroup,
        chapelGroup,
        courtyardGroup,
      ]),
    ];
  },
});