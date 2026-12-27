// REFERENCE
// subject: Lockheed Martin F-22 Raptor stealth air-dominance fighter jet (hero aircraft, nose +Z, tricycle landing gear down on y = 0)
// proportions: length 18.90 m (nose z = +9.45 to nozzle exit z = -9.45), wingspan 13.60 m (wingtips x = ±6.80), height ~5.10 m to canted tail tips, fuselage spine ~2.40 m and canopy crest ~2.96 m above ground; tricycle gear tyres grounded strictly at y = 0
// materials: low-observable stealth grey paint (256px paint maps, metallic 0.20, roughness 0.50), darker tactical grey panels/radome/seams, gold-tinted bubble canopy glass (alpha 0.32, doubleSided), burnt F119 nozzle metal (256px metal maps, metallic 0.90, roughness 0.48), missile grey body coat, dark cockpit/bay/duct interior, matte rubber tyres (roughness 0.90), subtle greenish emissive formation light strips
// signature details: faceted chined stealth fuselage loft with darker radome cone, caret-style angled trapezoidal air intakes with recessed dark ducts, gold-tinted lofted bubble canopy over cockpit tub/ejection seat/HUD, clipped diamond delta wings with dark flaperons and wingtip formation lights, twin 29-degree canted swept vertical tails with rudders and all-moving clipped diamond stabilators, dual rectangular serrated F119 thrust-vectoring nozzles with merged petals, open ventral weapon bay with internal ribs and 4 finned AMRAAM missiles, detailed tricycle oleo landing gear with open doors, blade antennas, pitot probes, and fuselage panel seams

import {
  defineAsset,
  group,
  part,
  box,
  cylinder,
  cone,
  sphere,
  torus,
  loft,
  extrude,
  transformGeometry,
  mergeGeometries,
} from "tideforge";

// Helper: create a thin horizontal slab from an XZ polygon outline (points given as [x, z])
function flatSlab(pointsXZ: [number, number][], thickness: number, yCenter: number) {
  // extrude lies in XY centered on Z; rot X = +PI/2 maps (x, y, 0) -> (x, 0, +y)
  return transformGeometry(extrude({ points: pointsXZ, depth: thickness }), {
    pos: [0, yCenter, 0],
    rot: [Math.PI / 2, 0, 0],
  });
}

// Helper: build a faceted chined stealth fuselage cross-section (12 points CCW, constant count)
function fuselageSection(
  z: number,
  halfW: number,
  yBelly: number,
  yChine: number,
  yShoulder: number,
  ySpine: number,
  shoulderW: number,
  spineW: number
) {
  const bellyW = halfW * 0.68;
  return {
    z,
    points: [
      [-bellyW, yBelly],
      [bellyW, yBelly],
      [halfW * 0.90, (yBelly + yChine) * 0.5],
      [halfW, yChine],
      [halfW * 0.92, (yChine + yShoulder) * 0.5],
      [shoulderW, yShoulder],
      [spineW, ySpine],
      [-spineW, ySpine],
      [-shoulderW, yShoulder],
      [-halfW * 0.92, (yChine + yShoulder) * 0.5],
      [-halfW, yChine],
      [-halfW * 0.90, (yBelly + yChine) * 0.5],
    ],
  };
}

// Main faceted chined fuselage + radome cone + dorsal spine fairing
function buildFuselage() {
  // Darker stealth radome nose (z = +6.35 to +9.45)
  const radome = loft({
    sections: [
      fuselageSection(6.35, 0.90, 1.38, 1.66, 2.02, 2.22, 0.60, 0.22),
      fuselageSection(7.40, 0.66, 1.44, 1.66, 1.90, 2.03, 0.42, 0.14),
      fuselageSection(8.55, 0.34, 1.52, 1.66, 1.77, 1.83, 0.20, 0.06),
      fuselageSection(9.45, 0.04, 1.63, 1.66, 1.68, 1.70, 0.03, 0.01),
    ],
    cap: true,
  });

  // Main chined forward, mid-body (weapon bay), and rear nacelle fuselage (z = -8.20 to +6.38)
  const body = loft({
    sections: [
      fuselageSection(-8.20, 1.48, 1.36, 1.62, 1.96, 2.08, 1.24, 0.52),
      fuselageSection(-6.80, 1.66, 1.30, 1.60, 2.02, 2.16, 1.38, 0.56),
      fuselageSection(-4.80, 1.82, 1.26, 1.58, 2.12, 2.28, 1.46, 0.54),
      fuselageSection(-2.40, 1.96, 1.24, 1.58, 2.22, 2.38, 1.50, 0.50),
      fuselageSection(0.40, 1.92, 1.24, 1.58, 2.24, 2.40, 1.44, 0.48),
      fuselageSection(2.40, 1.62, 1.26, 1.60, 2.20, 2.36, 1.12, 0.42),
      fuselageSection(4.20, 1.22, 1.30, 1.62, 2.16, 2.32, 0.84, 0.34),
      fuselageSection(6.38, 0.90, 1.38, 1.66, 2.02, 2.22, 0.60, 0.22),
    ],
    cap: true,
  });

  // Dorsal spine fairing behind the canopy down toward the tail boom
  const spineFairing = loft({
    sections: [
      { z: -6.40, points: [[-0.46, 2.04], [0.46, 2.04], [0.22, 2.24], [-0.22, 2.24]] },
      { z: -3.20, points: [[-0.58, 2.18], [0.58, 2.18], [0.28, 2.48], [-0.28, 2.48]] },
      { z: 0.20, points: [[-0.56, 2.20], [0.56, 2.20], [0.28, 2.52], [-0.28, 2.52]] },
      { z: 1.95, points: [[-0.52, 2.16], [0.52, 2.16], [0.26, 2.46], [-0.26, 2.46]] },
    ],
    cap: true,
  });

  // Twin engine nacelle dorsal humps on the rear body
  const makeNacelle = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const x = side * 0.90;
    return [
      part(`nacelle_hump_${tag}`, box({ size: [0.98, 0.46, 5.40], bevel: 0.08 }), "airframeGrey", {
        pos: [x, 2.02, -5.10],
      }),
      part(`nacelle_heat_top_${tag}`, box({ size: [0.92, 0.08, 1.75], bevel: 0.02 }), "airframeDark", {
        pos: [x, 2.23, -7.25],
      }),
      part(`nacelle_heat_side_${tag}`, box({ size: [0.10, 0.48, 1.65], bevel: 0.02 }), "airframeDark", {
        pos: [x + side * 0.48, 1.76, -7.25],
      }),
    ];
  };

  // Thin dorsal panel seams & sawtooth-style maintenance strips
  const panelSeams = [];
  for (const s of [-1, 1]) {
    panelSeams.push(
      transformGeometry(box({ size: [0.05, 0.025, 4.40] }), { pos: [s * 0.98, 2.27, -1.60] }),
      transformGeometry(box({ size: [0.04, 0.025, 2.80] }), { pos: [s * 0.56, 2.34, 4.00] })
    );
  }
  panelSeams.push(
    transformGeometry(box({ size: [1.90, 0.025, 0.05] }), { pos: [0, 2.38, 1.25] }),
    transformGeometry(box({ size: [2.50, 0.025, 0.05] }), { pos: [0, 2.34, -1.80] }),
    transformGeometry(box({ size: [2.20, 0.025, 0.05] }), { pos: [0, 2.25, -4.60] }),
    transformGeometry(box({ size: [1.10, 0.025, 0.05] }), { pos: [0, 2.22, 6.32] })
  );

  // Subtle chine formation light strips on nose sides
  const chineLights = [
    part("chine_light_r", box({ size: [0.03, 0.04, 0.95] }), "formationLight", { pos: [1.06, 1.68, 4.90], rot: [0, -0.17, 0] }),
    part("chine_light_l", box({ size: [0.03, 0.04, 0.95] }), "formationLight", { pos: [-1.06, 1.68, 4.90], rot: [0, 0.17, 0] }),
  ];

  return group("fuselage", [
    part("radome_nose", radome, "airframeDark"),
    part("fuselage_body", body, "airframeGrey"),
    part("dorsal_spine", spineFairing, "airframeGrey"),
    part("center_boom_cap", box({ size: [0.76, 0.36, 1.45], bevel: 0.04 }), "airframeDark", {
      pos: [0, 1.94, -7.85],
    }),
    part("fuselage_panel_seams", mergeGeometries(panelSeams), "airframeDark"),
    ...makeNacelle(1),
    ...makeNacelle(-1),
    ...chineLights,
    // Pitot / air-data probes and spine blade antennas
    part("pitot_probe_r", cylinder({ radius: 0.016, height: 0.42, segments: 6 }), "airframeDark", {
      pos: [0.58, 1.62, 7.65],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("pitot_probe_l", cylinder({ radius: 0.016, height: 0.42, segments: 6 }), "airframeDark", {
      pos: [-0.58, 1.62, 7.65],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("spine_antenna_fwd", box({ size: [0.03, 0.28, 0.32], bevel: 0.008 }), "airframeDark", {
      pos: [0, 2.58, -0.60],
      rot: [-0.28, 0, 0],
    }),
    part("spine_antenna_aft", box({ size: [0.03, 0.24, 0.26], bevel: 0.008 }), "airframeDark", {
      pos: [0, 2.48, -3.55],
      rot: [-0.28, 0, 0],
    }),
    // Aerial refueling slipway recess & dorsal markings behind cockpit
    part("refuel_door", box({ size: [0.46, 0.03, 0.96], bevel: 0.008 }), "airframeDark", { pos: [0, 2.49, 0.55] }),
    part("refuel_slot", box({ size: [0.18, 0.04, 0.42] }), "cockpitDark", { pos: [0, 2.49, 0.58] }),
    part("spine_beacon", sphere({ radius: 0.055, widthSegments: 8, heightSegments: 6 }), "formationLight", { pos: [0, 2.46, -2.25] }),
    // Anti-collision dorsal sensor bump
    part("irst_bump", sphere({ radius: 0.09, widthSegments: 10, heightSegments: 8 }), "cockpitDark", {
      pos: [0, 2.26, 6.08],
      scale: [1.0, 0.72, 1.4],
    }),
    // Lower fuselage side weapon-bay seam strips
    part("side_bay_seam_r", box({ size: [0.03, 0.035, 3.30] }), "airframeDark", { pos: [1.84, 1.42, -0.30] }),
    part("side_bay_seam_l", box({ size: [0.03, 0.035, 3.30] }), "airframeDark", { pos: [-1.84, 1.42, -0.30] }),
    // Tail boom heat-shield trim strips & tactical sawtooth dorsal panels
    part("boom_trim_r", box({ size: [0.06, 0.16, 1.45] }), "nozzleMetal", { pos: [0.38, 1.88, -7.85] }),
    part("boom_trim_l", box({ size: [0.06, 0.16, 1.45] }), "nozzleMetal", { pos: [-0.38, 1.88, -7.85] }),
    part("dorsal_ram_panel_r", box({ size: [0.54, 0.03, 1.85], bevel: 0.008 }), "airframeDark", { pos: [1.02, 2.26, -3.10] }),
    part("dorsal_ram_panel_l", box({ size: [0.54, 0.03, 1.85], bevel: 0.008 }), "airframeDark", { pos: [-1.02, 2.26, -3.10] }),
    part("cannon_fairing_r", box({ size: [0.18, 0.11, 1.65], bevel: 0.03 }), "airframeDark", { pos: [1.46, 2.08, 1.15] }),
    part("cannon_muzzle_port", box({ size: [0.12, 0.08, 0.24], bevel: 0.01 }), "cockpitDark", { pos: [1.46, 2.08, 1.98] }),
    part("nose_chine_trim_r", box({ size: [0.08, 0.035, 2.65], bevel: 0.008 }), "airframeDark", { pos: [0.64, 1.66, 7.20], rot: [0, -0.22, 0] }),
    part("nose_chine_trim_l", box({ size: [0.08, 0.035, 2.65], bevel: 0.008 }), "airframeDark", { pos: [-0.64, 1.66, 7.20], rot: [0, 0.22, 0] }),
  ]);
}

// Cockpit tub, ejection seat headrest, instrument hood, HUD glass & gold-tinted bubble canopy
function buildCockpit() {
  const canopy = loft({
    sections: [
      { z: 1.85, points: [[-0.48, 2.22], [0.48, 2.22], [0.42, 2.38], [0.22, 2.52], [-0.22, 2.52], [-0.42, 2.38]] },
      { z: 2.85, points: [[-0.58, 2.20], [0.58, 2.20], [0.52, 2.58], [0.26, 2.90], [-0.26, 2.90], [-0.52, 2.58]] },
      { z: 4.10, points: [[-0.58, 2.18], [0.58, 2.18], [0.52, 2.60], [0.24, 2.96], [-0.24, 2.96], [-0.52, 2.60]] },
      { z: 5.20, points: [[-0.46, 2.14], [0.46, 2.14], [0.38, 2.46], [0.18, 2.68], [-0.18, 2.68], [-0.38, 2.46]] },
      { z: 6.05, points: [[-0.24, 2.08], [0.24, 2.08], [0.18, 2.20], [0.08, 2.25], [-0.08, 2.25], [-0.18, 2.20]] },
    ],
    cap: true,
  });

  const frameRail = loft({
    sections: [
      { z: 1.82, points: [[-0.52, 2.16], [0.52, 2.16], [0.48, 2.26], [-0.48, 2.26]] },
      { z: 3.90, points: [[-0.62, 2.14], [0.62, 2.14], [0.58, 2.25], [-0.58, 2.25]] },
      { z: 6.08, points: [[-0.27, 2.04], [0.27, 2.04], [0.23, 2.12], [-0.23, 2.12]] },
    ],
    cap: true,
  });

  return group("cockpit", [
    part("cockpit_tub", box({ size: [0.96, 0.34, 3.85], bevel: 0.03 }), "cockpitDark", { pos: [0, 2.12, 3.90] }),
    part("cockpit_frame_rail", frameRail, "cockpitDark"),
    part("ejection_seat_back", box({ size: [0.44, 0.62, 0.22], bevel: 0.03 }), "cockpitDark", {
      pos: [0, 2.40, 3.35],
      rot: [-0.26, 0, 0],
    }),
    part("ejection_seat_headrest", box({ size: [0.28, 0.24, 0.16], bevel: 0.025 }), "airframeDark", {
      pos: [0, 2.66, 3.24],
      rot: [-0.22, 0, 0],
    }),
    part("instrument_hood", box({ size: [0.66, 0.24, 0.56], bevel: 0.03 }), "cockpitDark", {
      pos: [0, 2.34, 4.92],
      rot: [0.18, 0, 0],
    }),
    part("hud_glass", box({ size: [0.24, 0.22, 0.02] }), "canopyGold", {
      pos: [0, 2.54, 4.78],
      rot: [-0.45, 0, 0],
    }),
    part("canopy_glass", canopy, "canopyGold"),
  ]);
}

// Caret-style swept trapezoidal side air intakes
function buildIntakes() {
  const makeSide = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const xIn = side * 1.15;
    const xOut = side * 2.04;
    const cowlPts: [number, number][] =
      side > 0
        ? [
            [xIn, 3.35],
            [xOut, 2.55],
            [xOut + 0.14, 0.25],
            [xIn - 0.10, -0.35],
          ]
        : [
            [xIn, 3.35],
            [xIn + 0.10, -0.35],
            [xOut - 0.14, 0.25],
            [xOut, 2.55],
          ];
    return group(`intake_${tag}`, [
      part(`intake_cowl_${tag}`, flatSlab(cowlPts, 0.84, 1.62), "airframeGrey"),
      part(`intake_lip_top_${tag}`, box({ size: [0.96, 0.09, 0.34], bevel: 0.015 }), "airframeDark", {
        pos: [side * 1.56, 2.02, 2.95],
        rot: [0, side * -0.56, side * -0.14],
      }),
      part(`intake_lip_outer_${tag}`, box({ size: [0.12, 0.82, 0.42], bevel: 0.015 }), "airframeDark", {
        pos: [side * 1.98, 1.62, 2.56],
        rot: [0.16, side * -0.25, side * -0.28],
      }),
      part(`intake_duct_${tag}`, box({ size: [0.74, 0.68, 0.65], bevel: 0.02 }), "cockpitDark", {
        pos: [side * 1.55, 1.60, 2.66],
        rot: [0, side * -0.42, 0],
      }),
      part(`intake_ramp_${tag}`, box({ size: [0.06, 0.68, 0.90], bevel: 0.01 }), "airframeDark", {
        pos: [side * 1.18, 1.60, 3.12],
        rot: [0, side * -0.06, 0],
      }),
      part(`intake_splitter_${tag}`, box({ size: [0.05, 0.74, 0.56], bevel: 0.01 }), "airframeGrey", {
        pos: [side * 1.32, 1.60, 3.22],
      }),
      part(`intake_lip_bot_${tag}`, box({ size: [0.94, 0.08, 0.34], bevel: 0.015 }), "airframeDark", {
        pos: [side * 1.56, 1.24, 2.75],
        rot: [0, side * -0.56, side * 0.14],
      }),
    ]);
  };
  return group("air_intakes", [makeSide(1), makeSide(-1)]);
}

// Clipped diamond delta wings (13.6 m span total, tips at x = ±6.8 m)
function buildWings() {
  const makeWing = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const s = side;
    // Main diamond clipped delta wing slab
    const wingPts: [number, number][] =
      s > 0
        ? [
            [1.42, 1.35],
            [6.78, -3.55],
            [6.78, -4.65],
            [1.58, -3.15],
          ]
        : [
            [-1.42, 1.35],
            [-1.58, -3.15],
            [-6.78, -4.65],
            [-6.78, -3.55],
          ];
    // Darker swept leading-edge flap strip
    const lePts: [number, number][] =
      s > 0
        ? [
            [1.42, 1.35],
            [6.78, -3.55],
            [6.78, -3.95],
            [1.48, 0.78],
          ]
        : [
            [-1.42, 1.35],
            [-1.48, 0.78],
            [-6.78, -3.95],
            [-6.78, -3.55],
          ];
    // Darker trailing-edge flaperon & aileron panels
    const flaperonPts: [number, number][] =
      s > 0
        ? [
            [1.68, -2.55],
            [4.15, -3.26],
            [4.15, -3.90],
            [1.58, -3.15],
          ]
        : [
            [-1.68, -2.55],
            [-1.58, -3.15],
            [-4.15, -3.90],
            [-4.15, -3.26],
          ];
    const aileronPts: [number, number][] =
      s > 0
        ? [
            [4.28, -3.32],
            [6.48, -3.98],
            [6.48, -4.55],
            [4.28, -3.94],
          ]
        : [
            [-4.28, -3.32],
            [-4.28, -3.94],
            [-6.48, -4.55],
            [-6.48, -3.98],
          ];

    return group(`wing_${tag}`, [
      part(`wing_main_${tag}`, flatSlab(wingPts, 0.16, 1.72), "airframeGrey"),
      part(`wing_root_blend_${tag}`, box({ size: [1.25, 0.34, 4.10], bevel: 0.08 }), "airframeGrey", {
        pos: [s * 1.92, 1.72, -1.05],
      }),
      part(`wing_leading_edge_${tag}`, flatSlab(lePts, 0.145, 1.72), "airframeDark"),
      part(`wing_flaperon_${tag}`, flatSlab(flaperonPts, 0.11, 1.71), "airframeDark"),
      part(`wing_aileron_${tag}`, flatSlab(aileronPts, 0.095, 1.71), "airframeDark"),
      part(`wing_tip_cap_${tag}`, box({ size: [0.14, 0.11, 1.12], bevel: 0.02 }), "airframeDark", {
        pos: [s * 6.76, 1.72, -4.10],
      }),
      part(`wing_tip_light_${tag}`, box({ size: [0.05, 0.055, 0.86] }), "formationLight", {
        pos: [s * 6.82, 1.72, -4.10],
      }),
      part(`wing_seam_mid_${tag}`, box({ size: [0.04, 0.18, 2.25] }), "airframeDark", {
        pos: [s * 4.21, 1.72, -2.55],
      }),
      part(`wing_act_in_${tag}`, box({ size: [0.16, 0.14, 0.76], bevel: 0.025 }), "airframeDark", {
        pos: [s * 2.85, 1.62, -3.15],
      }),
      part(`wing_act_out_${tag}`, box({ size: [0.14, 0.12, 0.68], bevel: 0.02 }), "airframeDark", {
        pos: [s * 5.05, 1.63, -3.72],
      }),
      part(`wing_root_light_${tag}`, box({ size: [0.06, 0.05, 0.62] }), "formationLight", {
        pos: [s * 1.92, 1.90, 0.35],
      }),
    ]);
  };
  return group("wings", [makeWing(1), makeWing(-1)]);
}

// Twin 29-degree canted vertical tails + clipped diamond horizontal stabilators
function buildTail() {
  const cant = (29 * Math.PI) / 180; // ~0.506 rad outward

  const makeVerticalTail = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    // Tail silhouette in YZ: extrude in XY (x = chord Z, y = height Y), rotate Y by -PI/2
    const finOutline: [number, number][] = [
      [1.35, 0.0],
      [-1.55, 0.0],
      [-2.15, 3.32],
      [-0.75, 3.32],
    ];
    const tipOutline: [number, number][] = [
      [-0.86, 3.04],
      [-2.08, 3.04],
      [-2.15, 3.32],
      [-0.75, 3.32],
    ];
    const rudderOutline: [number, number][] = [
      [-0.88, 0.18],
      [-1.52, 0.18],
      [-2.04, 2.86],
      [-1.34, 2.86],
    ];
    const finGeom = transformGeometry(extrude({ points: finOutline, depth: 0.14 }), {
      rot: [0, -Math.PI / 2, 0],
    });
    const tipGeom = transformGeometry(extrude({ points: tipOutline, depth: 0.148 }), {
      rot: [0, -Math.PI / 2, 0],
    });
    const rudderGeom = transformGeometry(extrude({ points: rudderOutline, depth: 0.152 }), {
      rot: [0, -Math.PI / 2, 0],
    });

    return group(
      `vtail_${tag}`,
      [
        part(`vtail_fin_${tag}`, finGeom, "airframeGrey"),
        part(`vtail_tip_${tag}`, tipGeom, "airframeDark"),
        part(`vtail_rudder_${tag}`, rudderGeom, "airframeDark"),
        part(`vtail_light_${tag}`, box({ size: [0.16, 0.09, 0.72] }), "formationLight", {
          pos: [side * 0.02, 2.52, -1.35],
        }),
        part(`vtail_root_${tag}`, box({ size: [0.34, 0.24, 3.05], bevel: 0.04 }), "airframeGrey", {
          pos: [0, 0.04, -0.10],
        }),
      ],
      { pos: [side * 1.48, 2.02, -6.30], rot: [0, 0, -side * cant] }
    );
  };

  const makeStabilator = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const s = side;
    const stabPts: [number, number][] =
      s > 0
        ? [
            [1.42, -5.85],
            [4.38, -7.80],
            [4.38, -8.52],
            [1.56, -8.30],
          ]
        : [
            [-1.42, -5.85],
            [-1.56, -8.30],
            [-4.38, -8.52],
            [-4.38, -7.80],
          ];
    const tePts: [number, number][] =
      s > 0
        ? [
            [1.56, -7.92],
            [4.38, -8.24],
            [4.38, -8.52],
            [1.56, -8.30],
          ]
        : [
            [-1.56, -7.92],
            [-1.56, -8.30],
            [-4.38, -8.52],
            [-4.38, -8.24],
          ];
    return group(`stabilator_${tag}`, [
      part(`stab_main_${tag}`, flatSlab(stabPts, 0.12, 1.64), "airframeGrey"),
      part(`stab_te_${tag}`, flatSlab(tePts, 0.105, 1.64), "airframeDark"),
    ]);
  };

  return group("empennage", [
    makeVerticalTail(1),
    makeVerticalTail(-1),
    makeStabilator(1),
    makeStabilator(-1),
    // Drag-chute / tailcone housing between the engines
    part("drag_chute_box", box({ size: [0.56, 0.42, 1.95], bevel: 0.04 }), "airframeGrey", {
      pos: [0, 1.92, -7.50],
    }),
    part("drag_chute_cap", box({ size: [0.46, 0.34, 0.16], bevel: 0.02 }), "airframeDark", {
      pos: [0, 1.92, -8.52],
    }),
  ]);
}

// Twin F119 rectangular serrated thrust-vectoring exhaust nozzles (exit at z = -9.45)
function buildNozzles() {
  const makeNozzle = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const petals = [];
    // 5 top + 5 bottom swept serrated petals merged per nozzle
    for (let i = 0; i < 5; i++) {
      const px = -0.34 + i * 0.17;
      petals.push(
        transformGeometry(box({ size: [0.145, 0.045, 0.56], bevel: 0.006 }), {
          pos: [px, 0.25, -0.32],
          rot: [-0.08, 0, 0],
        }),
        transformGeometry(box({ size: [0.145, 0.045, 0.56], bevel: 0.006 }), {
          pos: [px, -0.25, -0.32],
          rot: [0.08, 0, 0],
        })
      );
    }
    return group(
      `nozzle_${tag}`,
      [
        part(`nozzle_collar_${tag}`, box({ size: [1.04, 0.72, 0.86], bevel: 0.06 }), "nozzleMetal", {
          pos: [0, 0, 0.32],
        }),
        part(`nozzle_paddle_top_${tag}`, box({ size: [0.96, 0.09, 0.72], bevel: 0.015 }), "nozzleMetal", {
          pos: [0, 0.29, -0.22],
          rot: [-0.06, 0, 0],
        }),
        part(`nozzle_paddle_bot_${tag}`, box({ size: [0.96, 0.09, 0.72], bevel: 0.015 }), "nozzleMetal", {
          pos: [0, -0.29, -0.22],
          rot: [0.06, 0, 0],
        }),
        part(`nozzle_cheek_r_${tag}`, box({ size: [0.09, 0.62, 0.72], bevel: 0.015 }), "nozzleMetal", {
          pos: [0.46, 0, -0.22],
        }),
        part(`nozzle_cheek_l_${tag}`, box({ size: [0.09, 0.62, 0.72], bevel: 0.015 }), "nozzleMetal", {
          pos: [-0.46, 0, -0.22],
        }),
        part(`nozzle_petals_${tag}`, mergeGeometries(petals), "nozzleMetal"),
        part(`nozzle_core_${tag}`, box({ size: [0.80, 0.44, 0.14] }), "cockpitDark", {
          pos: [0, 0, -0.05],
        }),
      ],
      { pos: [side * 0.90, 1.66, -8.85] }
    );
  };
  return group("engines", [makeNozzle(1), makeNozzle(-1)]);
}

// Single AMRAAM missile geometry builder (3.65 m x 0.18 m diameter)
function buildAmraam(name: string, x: number, y: number, z: number) {
  const fins = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    // 4 mid-body fins
    fins.push(
      transformGeometry(box({ size: [0.022, 0.24, 0.42], bevel: 0.004 }), {
        pos: [Math.sin(a) * 0.16, Math.cos(a) * 0.16, 0.25],
        rot: [0, 0, -a],
      })
    );
    // 4 tail fins
    fins.push(
      transformGeometry(box({ size: [0.022, 0.28, 0.36], bevel: 0.004 }), {
        pos: [Math.sin(a) * 0.17, Math.cos(a) * 0.17, -1.52],
        rot: [0, 0, -a],
      })
    );
  }
  return group(
    name,
    [
      part(`${name}_body`, cylinder({ radius: 0.09, height: 3.15, segments: 12 }), "missileGrey", {
        pos: [0, 0, -0.25],
        rot: [Math.PI / 2, 0, 0],
      }),
      part(`${name}_nose`, cone({ radius: 0.09, height: 0.50, segments: 12 }), "cockpitDark", {
        pos: [0, 0, 1.575],
        rot: [Math.PI / 2, 0, 0],
      }),
      part(`${name}_fins`, mergeGeometries(fins), "airframeDark"),
    ],
    { pos: [x, y, z] }
  );
}

// Open ventral main weapon bay with internal ribs, doors open ~72 deg, and 4 AMRAAM missiles
function buildWeaponBay() {
  const ribs = [];
  for (let i = 0; i < 5; i++) {
    ribs.push(
      transformGeometry(box({ size: [2.04, 0.08, 0.09] }), {
        pos: [0, 1.24, -1.85 + i * 0.90],
      })
    );
  }
  return group("weapon_bay", [
    part("wbay_recess", box({ size: [2.08, 0.16, 4.10] }), "cockpitDark", { pos: [0, 1.28, -0.05] }),
    part("wbay_ribs", mergeGeometries(ribs), "airframeDark"),
    // Bay doors swung open downward ~72 degrees
    part("wbay_door_r", box({ size: [1.02, 0.045, 4.08], bevel: 0.008 }), "airframeGrey", {
      pos: [1.14, 0.80, -0.05],
      rot: [0, 0, -1.26],
    }),
    part("wbay_door_l", box({ size: [1.02, 0.045, 4.08], bevel: 0.008 }), "airframeGrey", {
      pos: [-1.14, 0.80, -0.05],
      rot: [0, 0, 1.26],
    }),
    part("wbay_rail_rack", box({ size: [1.65, 0.07, 0.14] }), "airframeDark", { pos: [0, 1.18, -0.05] }),
    // 4 AMRAAM missiles in a neat ventral row
    buildAmraam("amraam_1", -0.66, 1.07, -0.05),
    buildAmraam("amraam_2", -0.22, 1.07, -0.05),
    buildAmraam("amraam_3", 0.22, 1.07, -0.05),
    buildAmraam("amraam_4", 0.66, 1.07, -0.05),
  ]);
}

// Helper: single wheel (matte rubber tyre + dark hub + axle cap) resting strictly at y = 0
function buildWheel(name: string, x: number, yCenter: number, z: number, tyreRadius: number, tubeRadius: number) {
  const majorR = tyreRadius - tubeRadius;
  return group(
    name,
    [
      part(`${name}_tyre`, torus({ radius: majorR, tube: tubeRadius, radialSegments: 12, tubularSegments: 24 }), "rubber", {
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_hub`, cylinder({ radius: majorR * 0.62, height: tubeRadius * 1.45, segments: 14 }), "airframeDark", {
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_cap`, cylinder({ radius: majorR * 0.26, height: tubeRadius * 1.75, segments: 10 }), "nozzleMetal", {
        rot: [0, 0, Math.PI / 2],
      }),
    ],
    { pos: [x, yCenter, z] }
  );
}

// Tricycle landing gear down (nose tyre + 2 main tyres touching y = 0)
function buildLandingGear() {
  const makeMainGear = (side: number) => {
    const tag = side > 0 ? "r" : "l";
    const x = side * 1.66;
    return group(`gear_main_${tag}`, [
      buildWheel(`wheel_main_${tag}`, x, 0.48, -1.70, 0.48, 0.16),
      part(`mgear_bay_${tag}`, box({ size: [0.68, 0.14, 1.55] }), "cockpitDark", { pos: [x, 1.29, -1.70] }),
      part(`mgear_strut_${tag}`, cylinder({ radius: 0.068, height: 0.90, segments: 10 }), "nozzleMetal", {
        pos: [x, 0.90, -1.70],
      }),
      part(`mgear_oleo_${tag}`, cylinder({ radius: 0.052, height: 0.36, segments: 10 }), "airframeGrey", {
        pos: [x, 0.64, -1.70],
      }),
      part(`mgear_brace_${tag}`, cylinder({ radius: 0.034, height: 0.78, segments: 8 }), "airframeDark", {
        pos: [x - side * 0.16, 1.00, -1.38],
        rot: [0.58, 0, side * 0.36],
      }),
      part(`mgear_door_out_${tag}`, box({ size: [0.04, 0.44, 1.38], bevel: 0.008 }), "airframeGrey", {
        pos: [x + side * 0.36, 1.08, -1.70],
        rot: [0, 0, side * -0.18],
      }),
      part(`mgear_door_in_${tag}`, box({ size: [0.04, 0.38, 1.24], bevel: 0.008 }), "airframeGrey", {
        pos: [x - side * 0.34, 1.10, -1.70],
        rot: [0, 0, side * 0.18],
      }),
    ]);
  };

  return group("landing_gear", [
    // Nose gear (single wheel at z = +5.35, tyre bottom at y = 0)
    group("gear_nose", [
      buildWheel("wheel_nose", 0, 0.34, 5.35, 0.34, 0.115),
      part("ngear_bay", box({ size: [0.56, 0.14, 1.48] }), "cockpitDark", { pos: [0, 1.34, 5.20] }),
      part("ngear_strut", cylinder({ radius: 0.055, height: 1.02, segments: 10 }), "nozzleMetal", {
        pos: [0, 0.85, 5.35],
      }),
      part("ngear_oleo", cylinder({ radius: 0.042, height: 0.34, segments: 10 }), "airframeGrey", {
        pos: [0, 0.50, 5.35],
      }),
      part("ngear_drag_brace", cylinder({ radius: 0.028, height: 0.72, segments: 8 }), "airframeDark", {
        pos: [0, 1.04, 5.02],
        rot: [0.64, 0, 0],
      }),
      part("ngear_door_r", box({ size: [0.036, 0.42, 1.32], bevel: 0.008 }), "airframeGrey", {
        pos: [0.30, 1.14, 5.20],
        rot: [0, 0, -0.18],
      }),
      part("ngear_door_l", box({ size: [0.036, 0.42, 1.32], bevel: 0.008 }), "airframeGrey", {
        pos: [-0.30, 1.14, 5.20],
        rot: [0, 0, 0.18],
      }),
      part("ngear_light_housing", box({ size: [0.16, 0.11, 0.09], bevel: 0.012 }), "airframeDark", { pos: [0, 0.76, 5.42] }),
      part("ngear_light_lens", cylinder({ radius: 0.042, height: 0.03, segments: 10 }), "formationLight", {
        pos: [0, 0.76, 5.47],
        rot: [Math.PI / 2, 0, 0],
      }),
    ]),
    makeMainGear(1),
    makeMainGear(-1),
  ]);
}

export default defineAsset({
  name: "f22_raptor",
  title: "F-22 Raptor Fighter Jet",
  description:
    "Lockheed Martin F-22 Raptor stealth fighter jet with faceted chined fuselage, darker radome cone, caret-style air intakes, gold-tinted bubble canopy over detailed cockpit, clipped diamond delta wings with wingtip formation lights, twin 29-degree canted vertical tails and clipped stabilators, serrated F119 thrust-vectoring nozzles, open ventral weapon bay with 4 finned AMRAAM missiles, and grounded tricycle landing gear.",
  units: "meters",
  background: "#12181f",
  palette: {
    airframeGrey: {
      color: "#5f6870",
      roughness: 0.44,
      metallic: 0.26,
      texture: "paint",
      maps: { albedo: "paint", normal: "paint", orm: "paint" },
      mapSize: 512,
    },
    airframeDark: {
      color: "#3f464d",
      roughness: 0.48,
      metallic: 0.28,
      texture: "paint",
    },
    canopyGold: {
      color: "#9a7632",
      roughness: 0.04,
      metallic: 0.12,
      alpha: 0.42,
      doubleSided: true,
    },
    nozzleMetal: {
      color: "#35312e",
      roughness: 0.36,
      metallic: 0.92,
      texture: "metal",
      maps: { albedo: "metal", normal: "metal", orm: "metal" },
      mapSize: 512,
    },
    missileGrey: {
      color: "#5c6266",
      roughness: 0.46,
      metallic: 0.25,
      texture: "paint",
    },
    cockpitDark: {
      color: "#14181c",
      roughness: 0.65,
      metallic: 0.15,
    },
    rubber: {
      color: "#131313",
      roughness: 0.90,
      metallic: 0.0,
    },
    formationLight: {
      color: "#7dffb0",
      roughness: 0.30,
      metallic: 0.0,
      emissive: "#7dffb0",
      emissiveStrength: 0.6,
    },
  },
  budget: {
    triangles: 90000,
    bytes: 4000000,
    parts: 280,
  },
  views: {
    hero: { eye: [21.5, 8.4, 23.5], target: [0, 2.4, 0.3], fov: 34 },
    side: { eye: [0.8, 3.2, 30], target: [0, 2.8, 0], fov: 38 },
  },
  build: () => [
    group("root", [
      buildFuselage(),
      buildCockpit(),
      buildIntakes(),
      buildWings(),
      buildTail(),
      buildNozzles(),
      buildWeaponBay(),
      buildLandingGear(),
    ]),
  ],
});