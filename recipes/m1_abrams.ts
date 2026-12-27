// REFERENCE
// subject: M1A2 Abrams Main Battle Tank (desert tan hero vehicle, gun pointing +Z)
// proportions: hull length 7.93 m (z = -3.965..+3.965), width 3.66 m (x = -1.83..+1.83), turret roof height 2.44 m, overall length ~9.80 m with 120 mm gun forward; track width 0.64 m resting strictly on y = 0
// materials: desert tan painted armor (256px paint maps), darker tan seams/bolts/recesses, gun metal bare steel barrel/MG (256px metal maps), weathered dark steel tracks, matte black rubber road-wheel rims/pads/flaps, olive-drab stowage bags, dark tinted glass (alpha 0.28, doubleSided), emissive red rear tail lights
// signature details: sharply sloped glacis and lower front plate, mirrored 7-wheel running gear with front idlers, rear toothed drive sprockets, return rollers and 7 armored side skirts per side with rubber flaps, merged track link runs with guide horns and bottom rubber pads, engine deck louvered grille banks, driver hatch with 3 periscopes, angular composite turret with sloped cheeks and rear bustle rack + stowage, gunner primary sight, CITV, commander cupola with M2 .50 cal MG, dual 6-tube smoke grenade launchers, 2 whip antennas, wind sensor mast, GPS dome, 120 mm M256 smoothbore with thermal sleeve, bore evacuator and muzzle reference sensor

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
  transformGeometry,
  mergeGeometries,
  TAU,
} from "tideforge";

// Primary vehicle dimensions (metres)
const TRACK_X = 1.42; // Center of each 0.64 m wide track
const TRACK_W = 0.64;
const ROAD_WHEEL_R = 0.315; // Road wheel outer rubber radius
const TRACK_PAD_H = 0.042; // Track shoe + rubber pad thickness
const ROAD_WHEEL_Y = ROAD_WHEEL_R + TRACK_PAD_H; // 0.357 m -> bottom of track pads sits at y = 0.000
const ROAD_WHEEL_Z = [-2.35, -1.55, -0.75, 0.05, 0.85, 1.65, 2.45]; // 7 road wheels per side
const IDLER_Z = 3.22;
const IDLER_Y = 0.72;
const IDLER_R = 0.295;
const SPROCKET_Z = -3.14;
const SPROCKET_Y = 0.69;
const SPROCKET_R = 0.31;

// Helper: merge a row of thin bolts in the same painted armor color family
function buildBoltLine(
  points: [number, number, number][],
  radius = 0.018,
  height = 0.018,
  rot: [number, number, number] = [0, 0, 0]
) {
  return mergeGeometries(
    points.map((pos) =>
      transformGeometry(cylinder({ radius, height, segments: 6 }), { pos, rot })
    )
  );
}

// Helper: build one track shoe geometry (beveled steel block + centre guide horn + optional rubber pad)
function makeTrackShoe(
  pos: [number, number, number],
  pitchRad: number,
  withRubberPad: boolean
) {
  const pieces = [
    transformGeometry(box({ size: [TRACK_W, TRACK_PAD_H * 0.62, 0.145], bevel: 0.008 }), {
      pos: [0, 0, 0],
    }),
    // Twin end connector links (subtle outer hinge lugs)
    transformGeometry(box({ size: [TRACK_W + 0.036, TRACK_PAD_H * 0.55, 0.052], bevel: 0.004 }), {
      pos: [0, 0, 0.052],
    }),
    // Guide horn projecting inward/upward toward road wheel centre
    transformGeometry(box({ size: [0.055, 0.068, 0.065], bevel: 0.006 }), {
      pos: [0, 0.044, 0],
    }),
  ];
  if (withRubberPad) {
    pieces.push(
      transformGeometry(box({ size: [TRACK_W * 0.84, TRACK_PAD_H * 0.42, 0.118], bevel: 0.006 }), {
        pos: [0, -TRACK_PAD_H * 0.40, 0],
      })
    );
  }
  return transformGeometry(mergeGeometries(pieces), {
    pos,
    rot: [pitchRad, 0, 0],
  });
}

// Helper: build complete track link runs for one side (bottom, top, front idler wrap, rear sprocket wrap)
function buildTrackSide(side: number, tag: string) {
  const x = side * TRACK_X;

  // Bottom ground run: z = -2.35 to +2.45, bottom of rubber pad strictly at y = 0.000
  const botShoes = [];
  const botPads = [];
  const botCount = 29;
  for (let i = 0; i < botCount; i++) {
    const z = -2.38 + (i / (botCount - 1)) * 4.86;
    botShoes.push(
      transformGeometry(box({ size: [TRACK_W, 0.028, 0.148], bevel: 0.005 }), {
        pos: [x, 0.028, z],
      }),
      transformGeometry(box({ size: [0.052, 0.064, 0.062], bevel: 0.005 }), {
        pos: [x, 0.072, z],
      })
    );
    botPads.push(
      transformGeometry(box({ size: [TRACK_W * 0.82, 0.016, 0.116], bevel: 0.003 }), {
        pos: [x, 0.008, z],
      })
    );
  }

  // Upper return run (under side skirts)
  const topShoes = [];
  const topCount = 34;
  for (let i = 0; i < topCount; i++) {
    const t = i / (topCount - 1);
    const z = SPROCKET_Z + t * (IDLER_Z - SPROCKET_Z);
    const y = SPROCKET_Y + SPROCKET_R + 0.022 + t * 0.015;
    topShoes.push(
      transformGeometry(box({ size: [TRACK_W, 0.032, 0.148], bevel: 0.005 }), {
        pos: [x, y, z],
      })
    );
  }

  // Front angled run from last road wheel up to idler + arc wrap
  const frontRun = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const z = 2.45 + t * (IDLER_Z + 0.14 - 2.45);
    const y = 0.078 + t * (IDLER_Y - 0.16 - 0.078);
    frontRun.push(makeTrackShoe([x, y, z], -0.62, false));
  }
  for (let i = 0; i < 9; i++) {
    const a = -0.35 + (i / 8) * (Math.PI * 0.85);
    const z = IDLER_Z + Math.cos(a) * (IDLER_R + 0.025);
    const y = IDLER_Y + Math.sin(a) * (IDLER_R + 0.025);
    frontRun.push(makeTrackShoe([x, y, z], Math.PI / 2 - a, false));
  }

  // Rear angled run from first road wheel up to drive sprocket + arc wrap
  const rearRun = [];
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const z = -2.35 + t * (SPROCKET_Z - 0.14 - -2.35);
    const y = 0.078 + t * (SPROCKET_Y - 0.16 - 0.078);
    rearRun.push(makeTrackShoe([x, y, z], 0.62, false));
  }
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + 0.35 - (i / 8) * (Math.PI * 0.85);
    const z = SPROCKET_Z + Math.cos(a) * (SPROCKET_R + 0.025);
    const y = SPROCKET_Y + Math.sin(a) * (SPROCKET_R + 0.025);
    rearRun.push(makeTrackShoe([x, y, z], -(Math.PI / 2 - a), false));
  }

  return group(`${tag}_tracks`, [
    part(`${tag}_track_bottom_steel`, mergeGeometries(botShoes), "trackSteel"),
    part(`${tag}_track_bottom_pads`, mergeGeometries(botPads), "rubber"),
    part(`${tag}_track_top_run`, mergeGeometries(topShoes), "trackSteel"),
    part(`${tag}_track_front_wrap`, mergeGeometries(frontRun), "trackSteel"),
    part(`${tag}_track_rear_wrap`, mergeGeometries(rearRun), "trackSteel"),
  ]);
}

// Helper: build complete mirrored running gear for one side (7 road wheels, idler, toothed sprocket, return rollers, 7 armored skirts)
function buildRunningGearSide(side: number) {
  const tag = side > 0 ? "right" : "left";
  const wheelX = side * TRACK_X;
  const skirtX = side * 1.77;

  // 7 dual rubber-rimmed road wheels with torsion arms and hub caps
  const roadWheels = ROAD_WHEEL_Z.map((z, idx) => {
    const n = String(idx + 1).padStart(2, "0");
    return group(
      `${tag}_rw_${n}`,
      [
        // Outer & inner rubber tyres separated slightly for center guide horn channel
        part(`${tag}_rw_${n}_tyre_out`, cylinder({ radius: ROAD_WHEEL_R, height: 0.22, segments: 20 }), "rubber", {
          pos: [wheelX + side * 0.16, ROAD_WHEEL_Y, z],
          rot: [0, 0, Math.PI / 2],
        }),
        part(`${tag}_rw_${n}_tyre_in`, cylinder({ radius: ROAD_WHEEL_R, height: 0.22, segments: 20 }), "rubber", {
          pos: [wheelX - side * 0.16, ROAD_WHEEL_Y, z],
          rot: [0, 0, Math.PI / 2],
        }),
        // Desert tan painted steel dish rim
        part(`${tag}_rw_${n}_rim`, cylinder({ radius: ROAD_WHEEL_R - 0.052, height: 0.23, segments: 20 }), "desertTan", {
          pos: [wheelX + side * 0.16, ROAD_WHEEL_Y, z],
          rot: [0, 0, Math.PI / 2],
        }),
        // Hub cap
        part(`${tag}_rw_${n}_hub`, cylinder({ radius: 0.095, height: 0.065, segments: 12 }), "tanDark", {
          pos: [wheelX + side * 0.28, ROAD_WHEEL_Y, z],
          rot: [0, 0, Math.PI / 2],
        }),
        // Torsion suspension arm connecting back into lower hull tub
        part(`${tag}_rw_${n}_arm`, box({ size: [0.095, 0.115, 0.34], bevel: 0.014 }), "tanDark", {
          pos: [side * 1.12, ROAD_WHEEL_Y + 0.065, z + 0.12],
          rot: [0.35, 0, 0],
        }),
      ]
    );
  });

  // Sprocket teeth merged into one part per side
  const sprocketTeeth = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU;
    sprocketTeeth.push(
      transformGeometry(box({ size: [0.075, 0.048, 0.048], bevel: 0.005 }), {
        pos: [wheelX + side * 0.22, SPROCKET_Y + Math.sin(a) * (SPROCKET_R + 0.02), SPROCKET_Z + Math.cos(a) * (SPROCKET_R + 0.02)],
        rot: [-a, 0, 0],
      }),
      transformGeometry(box({ size: [0.075, 0.048, 0.048], bevel: 0.005 }), {
        pos: [wheelX - side * 0.22, SPROCKET_Y + Math.sin(a) * (SPROCKET_R + 0.02), SPROCKET_Z + Math.cos(a) * (SPROCKET_R + 0.02)],
        rot: [-a, 0, 0],
      })
    );
  }

  // 4 upper return rollers tucked behind the armored skirts
  const returnRollers = [-2.05, -0.75, 0.65, 2.05].map((z, idx) =>
    part(`${tag}_roller_${idx + 1}`, cylinder({ radius: 0.105, height: 0.42, segments: 14 }), "rubber", {
      pos: [wheelX, 0.91, z],
      rot: [0, 0, Math.PI / 2],
    })
  );

  // 7 hinged armored side-skirt panels with rubber lower flaps
  const skirtPanels = [];
  for (let i = 0; i < 7; i++) {
    const z = -2.72 + i * 0.94;
    const isFront = i === 6;
    const len = isFront ? 1.02 : 0.90;
    const h = isFront ? 0.56 : 0.52;
    const y = isFront ? 0.98 : 0.96;
    skirtPanels.push(
      group(`${tag}_skirt_${i + 1}`, [
        // Heavy armored skirt plate (alternating desertTan / tanDark for subtle panel tone variation)
        part(`${tag}_skirt_${i + 1}_plate`, box({ size: [0.115, h, len], bevel: 0.014 }), i === 3 ? "tanDark" : "desertTan", {
          pos: [skirtX, y, z],
        }),
        // Upper hinge pin bracket seam
        part(`${tag}_skirt_${i + 1}_seam`, box({ size: [0.125, 0.045, len * 0.96], bevel: 0.006 }), "tanDark", {
          pos: [skirtX, y + h * 0.44, z],
        }),
        // Lower flexible rubber skirt flap
        part(`${tag}_skirt_${i + 1}_flap`, box({ size: [0.036, 0.16, len * 0.96], bevel: 0.006 }), "rubber", {
          pos: [skirtX, y - h * 0.5 - 0.075, z],
        }),
        // Painted armor skirt bolts
        part(
          `${tag}_skirt_${i + 1}_bolts`,
          buildBoltLine(
            [
              [skirtX + side * 0.062, y + 0.18, z - len * 0.36],
              [skirtX + side * 0.062, y + 0.18, z + len * 0.36],
              [skirtX + side * 0.062, y - 0.18, z - len * 0.36],
              [skirtX + side * 0.062, y - 0.18, z + len * 0.36],
            ],
            0.014,
            0.014,
            [0, 0, Math.PI / 2]
          ),
          "tanDark"
        ),
      ])
    );
  }

  return group(`running_gear_${tag}`, [
    ...roadWheels,
    // Front idler wheel
    part(`${tag}_idler_wheel`, cylinder({ radius: IDLER_R, height: 0.56, segments: 20 }), "desertTan", {
      pos: [wheelX, IDLER_Y, IDLER_Z],
      rot: [0, 0, Math.PI / 2],
    }),
    part(`${tag}_idler_rim`, cylinder({ radius: IDLER_R + 0.01, height: 0.48, segments: 20 }), "trackSteel", {
      pos: [wheelX, IDLER_Y, IDLER_Z],
      rot: [0, 0, Math.PI / 2],
    }),
    part(`${tag}_idler_hub`, cylinder({ radius: 0.095, height: 0.62, segments: 12 }), "tanDark", {
      pos: [wheelX, IDLER_Y, IDLER_Z],
      rot: [0, 0, Math.PI / 2],
    }),
    // Rear toothed drive sprocket
    part(`${tag}_sprocket_drum`, cylinder({ radius: SPROCKET_R, height: 0.56, segments: 20 }), "tanDark", {
      pos: [wheelX, SPROCKET_Y, SPROCKET_Z],
      rot: [0, 0, Math.PI / 2],
    }),
    part(`${tag}_sprocket_teeth`, mergeGeometries(sprocketTeeth), "trackSteel"),
    part(`${tag}_sprocket_hub`, cylinder({ radius: 0.135, height: 0.64, segments: 14 }), "desertTan", {
      pos: [wheelX, SPROCKET_Y, SPROCKET_Z],
      rot: [0, 0, Math.PI / 2],
    }),
    // Return rollers
    ...returnRollers,
    // Side skirts
    ...skirtPanels,
    // Track runs
    buildTrackSide(side, tag),
  ]);
}

// Helper: build the M1A2 armored hull, sloped glacis, engine deck grilles, driver hatch, headlights, tail lights & tools
function buildHull() {
  // Build thin louvered slats for engine deck grilles
  const makeGrilleSlats = (xCenter: number, zCenter: number, width: number, length: number, count: number) => {
    const slats = [];
    for (let i = 0; i < count; i++) {
      const z = zCenter - length / 2 + ((i + 0.5) / count) * length;
      slats.push(
        transformGeometry(box({ size: [width, 0.022, 0.036], bevel: 0.003 }), {
          pos: [xCenter, 1.385, z],
          rot: [0.32, 0, 0],
        })
      );
    }
    return mergeGeometries(slats);
  };

  // Front glacis bolt row (painted armor color family)
  const glacisBolts = [];
  for (let i = 0; i < 8; i++) {
    glacisBolts.push([-0.92 + i * 0.263, 1.295, 2.02]);
  }

  return group("hull", [
    // Lower armored hull tub between tracks
    part("hull_lower_tub", box({ size: [2.16, 0.72, 6.90], bevel: 0.03 }), "tanDark", {
      pos: [0, 0.74, -0.18],
    }),
    // Upper hull superstructure decking
    part("hull_upper_deck", box({ size: [2.18, 0.34, 6.20], bevel: 0.025 }), "desertTan", {
      pos: [0, 1.20, -0.78],
    }),
    // Left and right armored sponsons over the tracks
    part("hull_sponson_r", box({ size: [0.76, 0.24, 7.65], bevel: 0.025 }), "desertTan", {
      pos: [1.45, 1.24, -0.08],
    }),
    part("hull_sponson_l", box({ size: [0.76, 0.24, 7.65], bevel: 0.025 }), "desertTan", {
      pos: [-1.45, 1.24, -0.08],
    }),
    // Sharply sloped front glacis plate (~82 deg from vertical / low wedge)
    part("hull_glacis", box({ size: [2.22, 0.22, 1.98], bevel: 0.025 }), "desertTan", {
      pos: [0, 1.13, 2.94],
      rot: [0.16, 0, 0],
    }),
    // Angled lower front nose plate
    part("hull_lower_front", box({ size: [2.22, 0.62, 0.38], bevel: 0.025 }), "tanDark", {
      pos: [0, 0.74, 3.74],
      rot: [0.58, 0, 0],
    }),
    // Front fender bevel caps protecting idler corners
    part("hull_fender_r", box({ size: [0.76, 0.14, 0.42], bevel: 0.02 }), "tanDark", {
      pos: [1.45, 1.15, 3.82],
      rot: [0.35, 0, 0],
    }),
    part("hull_fender_l", box({ size: [0.76, 0.14, 0.42], bevel: 0.02 }), "tanDark", {
      pos: [-1.45, 1.15, 3.82],
      rot: [0.35, 0, 0],
    }),
    // Rear engine exhaust plate
    part("hull_rear_plate", box({ size: [3.62, 0.68, 0.24], bevel: 0.025 }), "desertTan", {
      pos: [0, 1.00, -3.84],
    }),
    // Rear turbine exhaust louver boxes
    part("rear_exhaust_center", box({ size: [1.05, 0.34, 0.12], bevel: 0.012 }), "gunMetal", {
      pos: [0, 0.99, -3.96],
    }),
    part("rear_exhaust_r", box({ size: [0.68, 0.28, 0.12], bevel: 0.012 }), "tanDark", {
      pos: [1.10, 1.01, -3.95],
    }),
    part("rear_exhaust_l", box({ size: [0.68, 0.28, 0.12], bevel: 0.012 }), "tanDark", {
      pos: [-1.10, 1.01, -3.95],
    }),
    // Front & rear tow hooks / shackles
    part("tow_hook_fr", box({ size: [0.11, 0.12, 0.22], bevel: 0.015 }), "gunMetal", { pos: [0.82, 0.88, 3.92] }),
    part("tow_hook_fl", box({ size: [0.11, 0.12, 0.22], bevel: 0.015 }), "gunMetal", { pos: [-0.82, 0.88, 3.92] }),
    part("tow_hook_rr", box({ size: [0.11, 0.12, 0.20], bevel: 0.015 }), "gunMetal", { pos: [0.82, 0.72, -3.94] }),
    part("tow_hook_rl", box({ size: [0.11, 0.12, 0.20], bevel: 0.015 }), "gunMetal", { pos: [-0.82, 0.72, -3.94] }),
    // Front glacis painted bolts & lifting eyes
    part("hull_glacis_bolts", buildBoltLine(glacisBolts, 0.018, 0.018), "tanDark"),
    part("lift_eye_fr", torus({ radius: 0.048, tube: 0.014, radialSegments: 8, tubularSegments: 14 }), "tanDark", {
      pos: [1.12, 1.32, 3.55],
      rot: [0, 0, Math.PI / 2],
    }),
    part("lift_eye_fl", torus({ radius: 0.048, tube: 0.014, radialSegments: 8, tubularSegments: 14 }), "tanDark", {
      pos: [-1.12, 1.32, 3.55],
      rot: [0, 0, Math.PI / 2],
    }),
    // Non-slip dark texture strips on upper sponsons
    part("nonslip_r", box({ size: [0.58, 0.018, 2.35], bevel: 0.004 }), "tanDark", {
      pos: [1.45, 1.362, 1.45],
    }),
    part("nonslip_l", box({ size: [0.58, 0.018, 2.35], bevel: 0.004 }), "tanDark", {
      pos: [-1.45, 1.362, 1.45],
    }),
    // Driver's hatch with 3 periscopes at front centre
    group("driver_hatch", [
      part("driver_hatch_lid", cylinder({ radius: 0.34, height: 0.065, segments: 20 }), "desertTan", {
        pos: [0, 1.315, 2.35],
      }),
      part("driver_hatch_rim", torus({ radius: 0.34, tube: 0.020, radialSegments: 8, tubularSegments: 20 }), "tanDark", {
        pos: [0, 1.305, 2.35],
      }),
      part("driver_scope_c", box({ size: [0.16, 0.085, 0.14], bevel: 0.008 }), "tanDark", { pos: [0, 1.38, 2.52] }),
      part("driver_scope_c_glass", box({ size: [0.12, 0.045, 0.02], bevel: 0.003 }), "glass", { pos: [0, 1.38, 2.59] }),
      part("driver_scope_r", box({ size: [0.14, 0.080, 0.12], bevel: 0.008 }), "tanDark", { pos: [0.22, 1.38, 2.45], rot: [0, 0.42, 0] }),
      part("driver_scope_r_glass", box({ size: [0.10, 0.040, 0.02], bevel: 0.003 }), "glass", { pos: [0.25, 1.38, 2.50], rot: [0, 0.42, 0] }),
      part("driver_scope_l", box({ size: [0.14, 0.080, 0.12], bevel: 0.008 }), "tanDark", { pos: [-0.22, 1.38, 2.45], rot: [0, -0.42, 0] }),
      part("driver_scope_l_glass", box({ size: [0.10, 0.040, 0.02], bevel: 0.003 }), "glass", { pos: [-0.25, 1.38, 2.50], rot: [0, -0.42, 0] }),
    ]),
    // Rear engine deck louvered grille banks
    group("engine_deck", [
      part("deck_recess_r", box({ size: [0.96, 0.024, 1.48], bevel: 0.008 }), "gunMetal", { pos: [0.64, 1.362, -2.75] }),
      part("deck_recess_l", box({ size: [0.96, 0.024, 1.48], bevel: 0.008 }), "gunMetal", { pos: [-0.64, 1.362, -2.75] }),
      part("deck_grilles_r", makeGrilleSlats(0.64, -2.75, 0.90, 1.38, 14), "tanDark"),
      part("deck_grilles_l", makeGrilleSlats(-0.64, -2.75, 0.90, 1.38, 14), "tanDark"),
      // Fuel filler caps
      part("fuel_cap_r", cylinder({ radius: 0.085, height: 0.036, segments: 12 }), "tanDark", { pos: [1.46, 1.375, -1.85] }),
      part("fuel_cap_l", cylinder({ radius: 0.085, height: 0.036, segments: 12 }), "tanDark", { pos: [-1.46, 1.375, -1.85] }),
    ]),
    // Pioneer tools & braided steel tow cable along sponsons
    part("pioneer_shovel_handle", cylinder({ radius: 0.020, height: 1.05, segments: 8 }), "stowage", {
      pos: [1.46, 1.38, -0.55],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("pioneer_shovel_blade", box({ size: [0.22, 0.024, 0.28], bevel: 0.004 }), "gunMetal", {
      pos: [1.46, 1.38, -1.16],
    }),
    part(
      "tow_cable",
      tube({
        points: [
          [-1.52, 1.38, 2.25],
          [-1.56, 1.38, 0.85],
          [-1.54, 1.38, -0.85],
          [-1.48, 1.38, -2.35],
        ],
        radius: 0.022,
        radialSegments: 8,
      }),
      "trackSteel"
    ),
    // Front headlight clusters with glass lenses
    group("headlights", [
      part("hl_box_r", box({ size: [0.26, 0.14, 0.20], bevel: 0.012 }), "tanDark", { pos: [1.46, 1.39, 3.68] }),
      part("hl_lens_r", cylinder({ radius: 0.048, height: 0.03, segments: 12 }), "glass", {
        pos: [1.42, 1.39, 3.78],
        rot: [Math.PI / 2, 0, 0],
      }),
      part("hl_box_l", box({ size: [0.26, 0.14, 0.20], bevel: 0.012 }), "tanDark", { pos: [-1.46, 1.39, 3.68] }),
      part("hl_lens_l", cylinder({ radius: 0.048, height: 0.03, segments: 12 }), "glass", {
        pos: [-1.42, 1.39, 3.78],
        rot: [Math.PI / 2, 0, 0],
      }),
    ]),
    // Emissive red rear tail lights
    group("taillights", [
      part("tl_housing_r", box({ size: [0.22, 0.12, 0.08], bevel: 0.008 }), "tanDark", { pos: [1.52, 1.18, -3.96] }),
      part("tl_lamp_r", box({ size: [0.14, 0.07, 0.03], bevel: 0.005 }), "redLamp", { pos: [1.52, 1.18, -4.00] }),
      part("tl_housing_l", box({ size: [0.22, 0.12, 0.08], bevel: 0.008 }), "tanDark", { pos: [-1.52, 1.18, -3.96] }),
      part("tl_lamp_l", box({ size: [0.14, 0.07, 0.03], bevel: 0.005 }), "redLamp", { pos: [-1.52, 1.18, -4.00] }),
    ]),
  ]);
}

// Helper: build the angular M1A2 turret, rear bustle rack + stowage, cupola, M2 .50 cal MG, sights, smoke launchers, antennas & 120 mm gun
function buildTurretAndGun() {
  // Turret profile lofted front-to-back along Z for authentic Abrams wedge cheeks + wide rear bustle
  const turretSections = [
    {
      z: 1.56, // Front cheek tip around mantlet
      points: [
        [-0.95, 1.48],
        [-1.08, 1.84],
        [-0.90, 2.24],
        [0.90, 2.24],
        [1.08, 1.84],
        [0.95, 1.48],
      ],
    },
    {
      z: 0.55, // Widest shoulder behind sloped composite cheeks
      points: [
        [-1.56, 1.44],
        [-1.68, 1.86],
        [-1.44, 2.38],
        [1.44, 2.38],
        [1.68, 1.86],
        [1.56, 1.44],
      ],
    },
    {
      z: -1.45, // Turret sides
      points: [
        [-1.54, 1.46],
        [-1.62, 1.88],
        [-1.38, 2.42],
        [1.38, 2.42],
        [1.62, 1.88],
        [1.54, 1.46],
      ],
    },
    {
      z: -2.85, // Long rear ammo bustle
      points: [
        [-1.36, 1.54],
        [-1.44, 1.94],
        [-1.24, 2.40],
        [1.24, 2.40],
        [1.44, 1.94],
        [1.36, 1.54],
      ],
    },
  ];

  // Helper: 6-tube smoke grenade launcher bank angled forward
  const makeSmokeLauncher = (side: number) => {
    const tag = side > 0 ? "smoke_r" : "smoke_l";
    const tubes = [];
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        tubes.push(
          transformGeometry(cylinder({ radius: 0.042, height: 0.30, segments: 10 }), {
            pos: [side * (0.045 + col * 0.065), row * 0.092, 0],
            rot: [Math.PI / 2 - 0.34, side * (0.20 + col * 0.14), 0],
          })
        );
      }
    }
    return group(
      tag,
      [
        part(`${tag}_mount`, box({ size: [0.28, 0.24, 0.16], bevel: 0.012 }), "tanDark"),
        part(`${tag}_tubes`, mergeGeometries(tubes), "gunMetal"),
      ],
      { pos: [side * 1.62, 1.98, 0.42] }
    );
  };

  // Commander's cupola vision blocks (8 merged blocks around ring)
  const visionBlocks = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    visionBlocks.push(
      transformGeometry(box({ size: [0.14, 0.055, 0.06], bevel: 0.004 }), {
        pos: [Math.sin(a) * 0.34, 2.545, Math.cos(a) * 0.34],
        rot: [0, a, 0],
      })
    );
  }

  return group("turret_assembly", [
    // Main angular composite turret shell
    part("turret_body", loft({ sections: turretSections, cap: true }), "desertTan"),
    // Turret ring collar sitting cleanly onto hull upper deck
    part("turret_ring", cylinder({ radius: 1.18, height: 0.16, segments: 24 }), "tanDark", {
      pos: [0, 1.40, -0.05],
    }),
    // Roof blowout panels (tonal separation on turret roof)
    part("turret_blowout_r", box({ size: [1.04, 0.04, 1.05], bevel: 0.008 }), "tanDark", {
      pos: [0.58, 2.415, -2.02],
    }),
    part("turret_blowout_l", box({ size: [1.04, 0.04, 1.05], bevel: 0.008 }), "tanDark", {
      pos: [-0.58, 2.415, -2.02],
    }),
    // Sloped turret cheek panel accents
    part("turret_cheek_r", box({ size: [0.16, 0.68, 1.12], bevel: 0.02 }), "tanDark", {
      pos: [1.34, 1.88, 1.05],
      rot: [0, -0.46, 0],
    }),
    part("turret_cheek_l", box({ size: [0.16, 0.68, 1.12], bevel: 0.02 }), "tanDark", {
      pos: [-1.34, 1.88, 1.05],
      rot: [0, 0.46, 0],
    }),

    // Rear bustle rack tubular frame + olive stowage bags
    group("bustle_rack", [
      part(
        "bustle_rail_top",
        tube({
          points: [
            [1.26, 2.34, -2.82],
            [1.26, 2.34, -3.55],
            [-1.26, 2.34, -3.55],
            [-1.26, 2.34, -2.82],
          ],
          radius: 0.024,
          radialSegments: 8,
        }),
        "tanDark"
      ),
      part(
        "bustle_rail_bot",
        tube({
          points: [
            [1.26, 1.84, -2.82],
            [1.26, 1.84, -3.55],
            [-1.26, 1.84, -3.55],
            [-1.26, 1.84, -2.82],
          ],
          radius: 0.024,
          radialSegments: 8,
        }),
        "tanDark"
      ),
      part("bustle_post_rr", cylinder({ radius: 0.024, height: 0.52, segments: 8 }), "tanDark", { pos: [1.26, 2.09, -3.55] }),
      part("bustle_post_rl", cylinder({ radius: 0.024, height: 0.52, segments: 8 }), "tanDark", { pos: [-1.26, 2.09, -3.55] }),
      part("bustle_post_mc", cylinder({ radius: 0.022, height: 0.52, segments: 8 }), "tanDark", { pos: [0, 2.09, -3.55] }),
      part("bustle_floor", box({ size: [2.46, 0.032, 0.68], bevel: 0.008 }), "trackSteel", { pos: [0, 1.84, -3.20] }),
      // Stowage packs, duffel bags & rolled tarp
      part("stowage_pack_r", box({ size: [0.76, 0.44, 0.56], bevel: 0.06 }), "stowage", { pos: [0.72, 2.08, -3.22] }),
      part("stowage_pack_c", box({ size: [0.68, 0.38, 0.50], bevel: 0.05 }), "stowage", { pos: [-0.06, 2.06, -3.20], rot: [0, 0.08, 0] }),
      part("stowage_roll_l", cylinder({ radius: 0.16, height: 0.72, segments: 12 }), "stowage", {
        pos: [-0.82, 2.02, -3.22],
        rot: [0, 0, Math.PI / 2],
      }),
      part("stowage_tarp_top", cylinder({ radius: 0.12, height: 0.88, segments: 12 }), "stowage", {
        pos: [0.18, 2.38, -3.24],
        rot: [0, 0, Math.PI / 2],
      }),
    ]),

    // Gunner's primary sight housing (front right turret roof)
    group("gunner_primary_sight", [
      part("gps_housing", box({ size: [0.56, 0.36, 0.62], bevel: 0.022 }), "desertTan", { pos: [0.78, 2.54, 0.72] }),
      part("gps_door_seam", box({ size: [0.46, 0.26, 0.04], bevel: 0.008 }), "tanDark", { pos: [0.78, 2.54, 1.03] }),
      part("gps_glass", box({ size: [0.36, 0.18, 0.03], bevel: 0.004 }), "glass", { pos: [0.78, 2.54, 1.055] }),
    ]),

    // Commander's independent thermal viewer (CITV, front left turret roof)
    group("citv_viewer", [
      part("citv_base", cylinder({ radius: 0.22, height: 0.16, segments: 16 }), "tanDark", { pos: [-0.74, 2.48, 0.56] }),
      part("citv_head", cylinder({ radius: 0.19, height: 0.24, segments: 16 }), "desertTan", { pos: [-0.74, 2.66, 0.56] }),
      part("citv_window", box({ size: [0.22, 0.12, 0.04], bevel: 0.004 }), "glass", { pos: [-0.74, 2.68, 0.74] }),
    ]),

    // Commander's cupola + M2 .50 cal machine gun
    group("commander_cupola", [
      part("cupola_ring", cylinder({ radius: 0.38, height: 0.14, segments: 20 }), "tanDark", { pos: [0.64, 2.48, -0.32] }),
      part("cupola_hatch", cylinder({ radius: 0.32, height: 0.055, segments: 20 }), "desertTan", { pos: [0.64, 2.58, -0.32] }),
      part("cupola_vision_blocks", mergeGeometries(visionBlocks), "glass", { pos: [0.64, 0, -0.32] }),
      // Roof-mounted M2 .50 cal machine gun on pintle mount
      group(
        "m2_browning",
        [
          part("m2_pintle", cylinder({ radius: 0.032, height: 0.26, segments: 10 }), "gunMetal", { pos: [0, -0.10, 0] }),
          part("m2_receiver", box({ size: [0.11, 0.14, 0.48], bevel: 0.01 }), "gunMetal", { pos: [0, 0.04, 0] }),
          part("m2_jacket", cylinder({ radius: 0.034, height: 0.34, segments: 12 }), "gunMetal", {
            pos: [0, 0.05, 0.38],
            rot: [Math.PI / 2, 0, 0],
          }),
          part("m2_barrel", cylinder({ radius: 0.018, height: 0.72, segments: 10 }), "gunMetal", {
            pos: [0, 0.05, 0.78],
            rot: [Math.PI / 2, 0, 0],
          }),
          part("m2_ammo_box", box({ size: [0.16, 0.18, 0.26], bevel: 0.008 }), "stowage", {
            pos: [-0.15, 0.01, -0.02],
          }),
          part("m2_spade_grip", box({ size: [0.14, 0.11, 0.05], bevel: 0.008 }), "rubber", {
            pos: [0, 0.02, -0.26],
          }),
        ],
        { pos: [0.64, 2.80, -0.02], rot: [-0.12, 0, 0] }
      ),
    ]),

    // Loader's hatch (left roof)
    part("loader_hatch_ring", cylinder({ radius: 0.32, height: 0.08, segments: 18 }), "tanDark", {
      pos: [-0.62, 2.44, -0.35],
    }),
    part("loader_hatch_lid", cylinder({ radius: 0.28, height: 0.04, segments: 18 }), "desertTan", {
      pos: [-0.62, 2.49, -0.35],
    }),

    // Side smoke grenade launcher banks
    makeSmokeLauncher(1),
    makeSmokeLauncher(-1),

    // Dual whip antennas, crosswind sensor mast & GPS dome
    part("antenna_base_r", cylinder({ radius: 0.048, height: 0.12, segments: 10 }), "tanDark", { pos: [1.14, 2.46, -2.55] }),
    part("antenna_whip_r", cylinder({ radiusTop: 0.006, radiusBottom: 0.014, height: 1.48, segments: 8 }), "gunMetal", {
      pos: [1.14, 3.24, -2.62],
      rot: [-0.08, 0, 0],
    }),
    part("antenna_base_l", cylinder({ radius: 0.048, height: 0.12, segments: 10 }), "tanDark", { pos: [-1.14, 2.46, -2.55] }),
    part("antenna_whip_l", cylinder({ radiusTop: 0.006, radiusBottom: 0.014, height: 1.32, segments: 8 }), "gunMetal", {
      pos: [-1.14, 3.16, -2.60],
      rot: [-0.06, 0, 0],
    }),
    part("wind_mast_stalk", cylinder({ radius: 0.024, height: 0.42, segments: 10 }), "tanDark", { pos: [0.05, 2.60, -2.42] }),
    part("wind_mast_head", cylinder({ radius: 0.055, height: 0.06, segments: 12 }), "gunMetal", { pos: [0.05, 2.82, -2.42] }),
    part("gps_dome", sphere({ radius: 0.105, widthSegments: 14, heightSegments: 8 }), "desertTan", {
      pos: [-0.34, 2.44, -1.35],
      scale: [1, 0.55, 1],
    }),

    // Main 120 mm M256 smoothbore gun pointing horizontally +Z (~5.2 m from mantlet to tip)
    group("main_gun_120mm", [
      // Heavy armored mantlet rotor shield
      part("gun_mantlet", box({ size: [0.92, 0.62, 0.54], bevel: 0.04 }), "desertTan", {
        pos: [0, 1.90, 1.48],
      }),
      part("gun_mantlet_collar", cylinder({ radius: 0.18, height: 0.28, segments: 20 }), "tanDark", {
        pos: [0, 1.90, 1.80],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Rear thermal sleeve section
      part("gun_sleeve_rear", cylinder({ radius: 0.118, height: 1.65, segments: 22 }), "desertTan", {
        pos: [0, 1.90, 2.62],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Thicker eccentric bore evacuator (fume extractor) mid-barrel
      part("gun_bore_evacuator", cylinder({ radius: 0.168, height: 0.88, segments: 24 }), "tanDark", {
        pos: [0, 1.915, 3.82],
        rot: [Math.PI / 2, 0, 0],
      }),
      part("gun_evac_taper_rear", cone({ radius: 0.168, height: 0.18, segments: 20 }), "tanDark", {
        pos: [0, 1.915, 3.30],
        rot: [-Math.PI / 2, 0, 0],
      }),
      part("gun_evac_taper_front", cone({ radius: 0.168, height: 0.18, segments: 20 }), "tanDark", {
        pos: [0, 1.915, 4.34],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Forward stepped barrel & thermal sleeve
      part("gun_barrel_mid", cylinder({ radius: 0.098, height: 1.38, segments: 22 }), "desertTan", {
        pos: [0, 1.90, 4.98],
        rot: [Math.PI / 2, 0, 0],
      }),
      part("gun_barrel_tip", cylinder({ radius: 0.088, height: 0.56, segments: 20 }), "gunMetal", {
        pos: [0, 1.90, 5.76],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Barrel bore dark ring + muzzle reference sensor (MRS) mast
      part("gun_muzzle_collar", torus({ radius: 0.092, tube: 0.018, radialSegments: 8, tubularSegments: 20 }), "gunMetal", {
        pos: [0, 1.90, 6.02],
        rot: [Math.PI / 2, 0, 0],
      }),
      part("gun_mrs_mast", box({ size: [0.036, 0.11, 0.048], bevel: 0.004 }), "gunMetal", {
        pos: [0, 2.02, 5.96],
      }),
    ]),
  ]);
}

export default defineAsset({
  name: "m1_abrams",
  title: "M1 Abrams Main Battle Tank",
  description:
    "M1A2 Abrams main battle tank in desert tan with sloped glacis armor, mirrored 7-wheel running gear, rubber-padded track runs, louvered engine deck grilles, angular composite turret with rear bustle rack and stowage, commander cupola with M2 .50 cal MG, dual 6-tube smoke launchers, sights, antennas, and 120 mm smoothbore main gun.",
  units: "meters",
  background: "#14181d",
  palette: {
    desertTan: {
      color: "#a88e64",
      roughness: 0.56,
      metallic: 0.12,
      texture: "paint",
      maps: { albedo: "paint", normal: "paint", orm: "paint" },
      mapSize: 512,
    },
    tanDark: {
      color: "#766343",
      roughness: 0.62,
      metallic: 0.12,
      texture: "paint",
    },
    gunMetal: {
      color: "#23262a",
      roughness: 0.36,
      metallic: 0.90,
      texture: "metal",
      maps: { albedo: "metal", normal: "metal", orm: "metal" },
      mapSize: 512,
    },
    trackSteel: {
      color: "#4b4a45",
      roughness: 0.72,
      metallic: 0.78,
      texture: "metal",
    },
    rubber: {
      color: "#111111",
      roughness: 0.90,
      metallic: 0,
    },
    stowage: {
      color: "#5d5a3d",
      roughness: 0.88,
      metallic: 0.02,
      texture: "fabric",
    },
    glass: {
      color: "#24323c",
      roughness: 0.06,
      metallic: 0,
      alpha: 0.28,
      doubleSided: true,
    },
    redLamp: {
      color: "#b5261c",
      roughness: 0.30,
      metallic: 0.05,
      emissive: "#ff3a20",
      emissiveStrength: 0.8,
    },
  },
  budget: {
    triangles: 90000,
    bytes: 4200000,
    parts: 300,
  },
  views: {
    hero: { eye: [12.5, 4.9, 13.5], target: [0, 1.25, 0.7], fov: 32 },
    side: { eye: [21.5, 2.9, 1.0], target: [0, 1.35, 0.8], fov: 30 },
  },
  build: () => [
    group("root", [
      buildHull(),
      buildRunningGearSide(1),
      buildRunningGearSide(-1),
      buildTurretAndGun(),
    ]),
  ],
});