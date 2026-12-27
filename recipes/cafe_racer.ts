// REFERENCE
// subject: 1970s British-inspired café racer motorcycle (side-hero vehicle, front +Z)
// proportions: overall length ~2.03 m, wheelbase 1.38 m (rear z = -0.70, front z = +0.68), handlebar width ~0.72 m, seat height ~0.80 m, overall height ~1.05 m; both tyres touch y = 0 (rear diameter 0.63 m, front 0.64 m, width 0.14 m)
// materials: British racing green painted tank/tail (256px paint maps), cream centre stripe, polished chrome rims/exhaust/forks/gauges, brushed aluminium fenders/covers, dark engine alloy crankcase/frame (256px metal maps), matte black rubber tyres/grips/knee pads, brown leather seat (256px leather maps), emissive red tail-light accent
// signature details: 28-spoke wire wheels with front drum brake and rear sprocket/chain, raked front forks with triple clamps and round headlight + dual gauges, clip-on bars with mirrors/levers/cables, sculpted teardrop loft tank with knee pads and Monza cap, parallel-twin finned engine with velocity-stack carbs and 2-into-1 chrome megaphone muffler, twin coil-spring shocks, tuck-and-roll café seat with racing green hump tail, folded side stand and rearsets

import {
  defineAsset,
  group,
  part,
  box,
  cylinder,
  sphere,
  torus,
  lathe,
  loft,
  tube,
  transformGeometry,
  mergeGeometries,
  TAU,
} from "tideforge";

// Exact wheel geometry constants (metres)
const REAR_Z = -0.70;
const FRONT_Z = 0.68;
const TYRE_WIDTH = 0.14;
const TYRE_TUBE_R = TYRE_WIDTH / 2; // 0.070 m
const REAR_OUTER_R = 0.315; // 0.63 m diameter
const FRONT_OUTER_R = 0.320; // 0.64 m diameter
const REAR_MAJOR_R = REAR_OUTER_R - TYRE_TUBE_R; // 0.245 m -> bottom at y = 0
const FRONT_MAJOR_R = FRONT_OUTER_R - TYRE_TUBE_R; // 0.250 m -> bottom at y = 0

// Helper: merge N spoke tubes crisscrossing from left/right hub flanges to rim
function buildSpokesGeometry(rimR: number, hubR: number, flangeX: number, count: number) {
  const geoms = [];
  for (let i = 0; i < count; i++) {
    const aRim = (i / count) * TAU;
    const side = i % 2 === 0 ? 1 : -1;
    const twist = (i % 4 < 2 ? 1 : -1) * 0.24;
    const aHub = aRim + twist;
    const p0: [number, number, number] = [side * flangeX, Math.sin(aHub) * hubR, Math.cos(aHub) * hubR];
    const p1: [number, number, number] = [side * 0.008, Math.sin(aRim) * rimR, Math.cos(aRim) * rimR];
    geoms.push(tube({ points: [p0, p1], radius: 0.0024, radialSegments: 6 }));
  }
  return mergeGeometries(geoms);
}

// Helper: flush low-profile vintage road tyre tread ribs merged around the circumference
function buildTyreTread(outerR: number, count: number) {
  const geoms = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU;
    geoms.push(
      transformGeometry(box({ size: [0.072, 0.005, 0.018], bevel: 0.001 }), {
        pos: [0, Math.sin(a) * (outerR - 0.0055), Math.cos(a) * (outerR - 0.0055)],
        rot: [Math.PI / 2 - a, 0, 0],
      })
    );
  }
  return mergeGeometries(geoms);
}

// Helper: build a complete spoked wheel (tyre, chrome rim, hub, spokes, valve stem, axle)
function buildWheel(
  name: string,
  z: number,
  majorR: number,
  outerR: number,
  isFront: boolean
) {
  const rimR = majorR - 0.056;
  const hubR = 0.052;
  const flangeX = 0.044;
  const spokesCount = 28;
  const extraParts = [];

  if (isFront) {
    // Classic front drum brake plate on right (+X) and torque arm
    extraParts.push(
      part(`${name}_drum_body`, cylinder({ radius: 0.092, height: 0.052, segments: 24 }), "aluminium", {
        pos: [0.016, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_drum_lip`, torus({ radius: 0.090, tube: 0.006, radialSegments: 8, tubularSegments: 24 }), "chrome", {
        pos: [0.041, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_drum_arm`, box({ size: [0.008, 0.018, 0.095], bevel: 0.002 }), "chrome", {
        pos: [0.050, 0.048, -0.030],
        rot: [-0.45, 0, 0],
      }),
      part(`${name}_speedo_drive`, cylinder({ radius: 0.022, height: 0.018, segments: 12 }), "engineAlloy", {
        pos: [-0.068, 0, 0],
        rot: [0, 0, Math.PI / 2],
      })
    );
  } else {
    // Rear sprocket + tooth ring on left (-X) side
    const toothGeoms = [];
    const sprocketR = 0.112;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU;
      toothGeoms.push(
        transformGeometry(box({ size: [0.008, 0.012, 0.009] }), {
          pos: [-0.088, Math.sin(a) * sprocketR, Math.cos(a) * sprocketR],
          rot: [-a, 0, 0],
        })
      );
    }
    extraParts.push(
      part(`${name}_rear_drum`, cylinder({ radius: 0.078, height: 0.044, segments: 22 }), "engineAlloy", {
        pos: [0.020, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_sprocket_disc`, cylinder({ radius: sprocketR - 0.004, height: 0.008, segments: 28 }), "aluminium", {
        pos: [-0.088, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_sprocket_teeth`, mergeGeometries(toothGeoms), "chrome"),
      part(`${name}_sprocket_bolts`, mergeGeometries(
        Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * TAU;
          return transformGeometry(cylinder({ radius: 0.006, height: 0.012, segments: 8 }), {
            pos: [-0.090, Math.sin(a) * 0.048, Math.cos(a) * 0.048],
            rot: [0, 0, Math.PI / 2],
          });
        })
      ), "engineAlloy")
    );
  }

  return group(
    name,
    [
      // Rounded rubber tyre torus (axis along X, bottom touches y = 0)
      part(
        `${name}_tyre`,
        torus({ radius: majorR, tube: TYRE_TUBE_R, radialSegments: 16, tubularSegments: 36 }),
        "rubber",
        { rot: [0, 0, Math.PI / 2] }
      ),
      // Subtle tyre tread blocks around outer circumference
      part(`${name}_tread`, buildTyreTread(outerR, 36), "rubber"),
      // Chrome rim hoop
      part(
        `${name}_rim`,
        torus({ radius: rimR, tube: 0.020, radialSegments: 12, tubularSegments: 32 }),
        "chrome",
        { rot: [0, 0, Math.PI / 2] }
      ),
      // Central hub barrel
      part(`${name}_hub`, cylinder({ radius: 0.042, height: 0.118, segments: 20 }), "aluminium", {
        rot: [0, 0, Math.PI / 2],
      }),
      // Left and right spoke flanges
      part(`${name}_flange_r`, cylinder({ radius: hubR + 0.006, height: 0.009, segments: 20 }), "chrome", {
        pos: [flangeX, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_flange_l`, cylinder({ radius: hubR + 0.006, height: 0.009, segments: 20 }), "chrome", {
        pos: [-flangeX, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      // 28 wire spokes merged into one part
      part(`${name}_spokes`, buildSpokesGeometry(rimR - 0.008, hubR, flangeX, spokesCount), "chrome"),
      // Valve stem
      part(`${name}_valve_stem`, cylinder({ radius: 0.0038, height: 0.026, segments: 8 }), "chrome", {
        pos: [0.006, -(rimR - 0.028), 0],
      }),
      // Axle shaft and end nuts
      part(`${name}_axle`, cylinder({ radius: 0.011, height: 0.230, segments: 12 }), "chrome", {
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_axle_nut_r`, cylinder({ radius: 0.016, height: 0.014, segments: 6 }), "engineAlloy", {
        pos: [0.112, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      part(`${name}_axle_nut_l`, cylinder({ radius: 0.016, height: 0.014, segments: 6 }), "engineAlloy", {
        pos: [-0.112, 0, 0],
        rot: [0, 0, Math.PI / 2],
      }),
      ...extraParts,
    ],
    { pos: [0, outerR, z] }
  );
}

// Helper: build an arc of curved fender points around a wheel center
function buildFenderArc(
  radius: number,
  width: number,
  thickness: number,
  startDeg: number,
  endDeg: number,
  steps = 16
) {
  const sections = [];
  const halfW = width / 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = ((startDeg + (endDeg - startDeg) * t) * Math.PI) / 180;
    const cy = Math.sin(a) * radius;
    const cz = Math.cos(a) * radius;
    const ny = Math.sin(a);
    const nz = Math.cos(a);
    sections.push({
      z: cz,
      points: [
        [-halfW, cy - ny * 0.008],
        [-halfW * 0.55, cy + ny * thickness],
        [halfW * 0.55, cy + ny * thickness],
        [halfW, cy - ny * 0.008],
        [halfW * 0.85, cy - ny * (thickness * 0.8 + 0.008)],
        [-halfW * 0.85, cy - ny * (thickness * 0.8 + 0.008)],
      ],
    });
  }
  return loft({ sections, cap: true });
}

// Helper: build the raked front forks, triple clamps, short front fender, headlight, gauges & turn signals
function buildFrontEnd() {
  const rake = -0.464; // ~26.6 deg forward rake down to front axle z = 0.68, y = 0.32
  const forkTopY = 0.85;
  const forkTopZ = 0.415;
  const legX = 0.095;

  const makeForkLeg = (side: number) => {
    const tag = side > 0 ? "fork_r" : "fork_l";
    return group(
      tag,
      [
        // Chrome upper stanchion tube
        part(`${tag}_upper`, cylinder({ radius: 0.0185, height: 0.42, segments: 16 }), "chrome", {
          pos: [0, -0.20, 0],
        }),
        // Rubber dust seal gaiter collar
        part(`${tag}_seal`, cylinder({ radius: 0.025, height: 0.026, segments: 16 }), "rubber", {
          pos: [0, -0.355, 0],
        }),
        // Lower slider leg (dark engine alloy)
        part(`${tag}_lower`, cylinder({ radius: 0.0245, height: 0.25, segments: 16 }), "engineAlloy", {
          pos: [0, -0.485, 0],
        }),
        // Lower fork cap bolt / axle boss
        part(`${tag}_boss`, cylinder({ radius: 0.022, height: 0.028, segments: 14 }), "aluminium", {
          pos: [0, -0.595, 0],
          rot: [0, 0, Math.PI / 2],
        }),
        // Upper fork cap nut
        part(`${tag}_cap`, cylinder({ radius: 0.021, height: 0.014, segments: 6 }), "chrome", {
          pos: [0, 0.014, 0],
        }),
      ],
      { pos: [side * legX, 0, 0] }
    );
  };

  // Front headlight assembly mounted forward of upper triple clamp
  const headlight = group(
    "headlight_assembly",
    [
      // Left and right mounting ears
      part("hl_ear_r", box({ size: [0.006, 0.028, 0.115], bevel: 0.001 }), "chrome", {
        pos: [0.088, 0, -0.025],
      }),
      part("hl_ear_l", box({ size: [0.006, 0.028, 0.115], bevel: 0.001 }), "chrome", {
        pos: [-0.088, 0, -0.025],
      }),
      // Chrome rear shell bucket
      part(
        "hl_bucket",
        lathe({
          profile: [
            [0.0, -0.095],
            [0.036, -0.092],
            [0.068, -0.072],
            [0.086, -0.038],
            [0.090, 0.005],
            [0.086, 0.012],
          ],
          segments: 24,
        }),
        "chrome",
        { rot: [Math.PI / 2, 0, 0] }
      ),
      // Front bezel ring
      part("hl_bezel", torus({ radius: 0.086, tube: 0.010, radialSegments: 10, tubularSegments: 28 }), "chrome", {
        pos: [0, 0, 0.015],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Inner reflector cone/dish
      part("hl_reflector", cylinder({ radiusTop: 0.078, radiusBottom: 0.024, height: 0.036, segments: 24 }), "aluminium", {
        pos: [0, 0, -0.002],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Subtle warm headlight lens face
      part("hl_lens", cylinder({ radius: 0.077, height: 0.008, segments: 24 }), "creamStripe", {
        pos: [0, 0, 0.017],
        rot: [Math.PI / 2, 0, 0],
      }),
      // Chrome bulb cap in center of lens
      part("hl_bulb_cap", sphere({ radius: 0.014, widthSegments: 10, heightSegments: 8 }), "chrome", {
        pos: [0, 0, 0.016],
      }),
    ],
    { pos: [0, -0.105, 0.130], rot: [-rake, 0, 0] }
  );

  // Small chrome front turn signals
  const makeTurnSignal = (side: number, name: string, y: number, z: number) =>
    group(
      name,
      [
        part(`${name}_stalk`, cylinder({ radius: 0.006, height: 0.056, segments: 8 }), "chrome", {
          pos: [side * 0.028, 0, 0],
          rot: [0, 0, Math.PI / 2],
        }),
        part(`${name}_body`, cylinder({ radius: 0.020, height: 0.036, segments: 14 }), "chrome", {
          pos: [side * 0.058, 0, 0],
          rot: [Math.PI / 2, 0, 0],
        }),
        part(`${name}_lens`, sphere({ radius: 0.018, widthSegments: 10, heightSegments: 8 }), "creamStripe", {
          pos: [side * 0.058, 0, 0.016],
          scale: [1, 1, 0.6],
        }),
      ],
      { pos: [side * 0.105, y, z] }
    );

  // Dual classic gauge pods (speedometer + tach)
  const makeGauge = (side: number, label: string) =>
    group(
      label,
      [
        part(`${label}_cup`, cylinder({ radius: 0.040, height: 0.052, segments: 20 }), "chrome", {
          pos: [0, 0, 0],
        }),
        part(`${label}_bezel`, torus({ radius: 0.040, tube: 0.0045, radialSegments: 8, tubularSegments: 20 }), "engineAlloy", {
          pos: [0, 0.026, 0],
        }),
        part(`${label}_face`, cylinder({ radius: 0.036, height: 0.004, segments: 20 }), "creamStripe", {
          pos: [0, 0.025, 0],
        }),
        part(`${label}_needle`, box({ size: [0.003, 0.003, 0.028] }), "redAccent", {
          pos: [0.005 * side, 0.028, 0.005],
          rot: [0, side * 0.55, 0],
        }),
      ],
      { pos: [side * 0.046, 0.056, 0.052], rot: [0.68, 0, 0] }
    );

  return group("front_end", [
    // Raked fork assembly anchored at steering head
    group(
      "fork_assembly",
      [
        // Steering stem inside head tube
        part("steering_stem", cylinder({ radius: 0.020, height: 0.22, segments: 14 }), "engineAlloy", {
          pos: [0, -0.075, -0.048],
        }),
        // Upper triple clamp plate
        part("triple_clamp_top", box({ size: [0.236, 0.020, 0.078], bevel: 0.004 }), "aluminium", {
          pos: [0, -0.005, -0.018],
        }),
        // Lower triple clamp plate
        part("triple_clamp_bot", box({ size: [0.240, 0.024, 0.082], bevel: 0.004 }), "aluminium", {
          pos: [0, -0.155, -0.018],
        }),
        // Central steering stem chrome nut
        part("stem_top_nut", cylinder({ radius: 0.019, height: 0.016, segments: 6 }), "chrome", {
          pos: [0, 0.012, -0.046],
        }),
        // Left & right fork legs
        makeForkLeg(1),
        makeForkLeg(-1),
        // Headlight & gauges
        headlight,
        makeGauge(1, "gauge_tach"),
        makeGauge(-1, "gauge_speedo"),
      ],
      { pos: [0, forkTopY, forkTopZ], rot: [rake, 0, 0] }
    ),
    // Short brushed aluminium front fender over front wheel
    group(
      "front_fender_group",
      [
        part("front_fender", buildFenderArc(FRONT_OUTER_R + 0.016, 0.132, 0.014, 52, 128, 16), "aluminium"),
        part("front_fender_stay_r", tube({ points: [[0.095, 0.01, -0.01], [0.068, 0.26, 0.19]], radius: 0.0045, radialSegments: 6 }), "chrome"),
        part("front_fender_stay_l", tube({ points: [[-0.095, 0.01, -0.01], [-0.068, 0.26, 0.19]], radius: 0.0045, radialSegments: 6 }), "chrome"),
      ],
      { pos: [0, FRONT_OUTER_R, FRONT_Z] }
    ),
    // Front turn signals
    makeTurnSignal(1, "signal_front_r", 0.77, 0.49),
    makeTurnSignal(-1, "signal_front_l", 0.77, 0.49),
  ]);
}

// Helper: build clip-on handlebars with ribbed rubber grips, levers, mirrors, master cylinder & cables
function buildHandlebars() {
  const makeClipOnSide = (side: number) => {
    const tag = side > 0 ? "bar_r" : "bar_l";
    const ribGeoms = [];
    for (let i = 0; i < 9; i++) {
      ribGeoms.push(
        transformGeometry(torus({ radius: 0.0172, tube: 0.0022, radialSegments: 6, tubularSegments: 14 }), {
          pos: [side * (0.235 + i * 0.013), 0.798 - i * 0.002, 0.345 - i * 0.003],
          rot: [0, -side * 0.26, Math.PI / 2],
        })
      );
    }

    return group(tag, [
      // Clip-on clamp collar on fork tube
      part(`${tag}_clamp`, cylinder({ radius: 0.026, height: 0.026, segments: 14 }), "engineAlloy", {
        pos: [side * 0.098, 0.822, 0.415],
        rot: [-0.464, 0, 0],
      }),
      // Swept-back dropped bar tube
      part(
        `${tag}_tube`,
        tube({
          points: [
            [side * 0.105, 0.818, 0.405],
            [side * 0.215, 0.802, 0.355],
            [side * 0.355, 0.782, 0.312],
          ],
          radius: 0.0125,
          radialSegments: 10,
        }),
        "chrome"
      ),
      // Black rubber grip sleeve
      part(`${tag}_grip`, cylinder({ radius: 0.0168, height: 0.118, segments: 14 }), "rubber", {
        pos: [side * 0.290, 0.791, 0.331],
        rot: [0, -side * 0.28, Math.PI / 2 + side * 0.14],
      }),
      // Moulded grip ribs
      part(`${tag}_grip_ribs`, mergeGeometries(ribGeoms), "rubber"),
      // Chrome bar-end cap
      part(`${tag}_end_cap`, sphere({ radius: 0.016, widthSegments: 10, heightSegments: 8 }), "chrome", {
        pos: [side * 0.358, 0.781, 0.311],
      }),
      // Brake / clutch lever perch & lever blade
      part(`${tag}_perch`, box({ size: [0.028, 0.026, 0.032], bevel: 0.003 }), "engineAlloy", {
        pos: [side * 0.205, 0.806, 0.365],
      }),
      part(
        `${tag}_lever`,
        tube({
          points: [
            [side * 0.215, 0.800, 0.392],
            [side * 0.275, 0.792, 0.388],
            [side * 0.335, 0.784, 0.372],
          ],
          radius: 0.0055,
          radialSegments: 8,
        }),
        "aluminium"
      ),
      part(`${tag}_lever_ball`, sphere({ radius: 0.0085, widthSegments: 8, heightSegments: 6 }), "aluminium", {
        pos: [side * 0.338, 0.784, 0.371],
      }),
      // Short round chrome mirror on stalk (overall bike height ~1.05 m)
      part(
        `${tag}_mirror_stalk`,
        tube({
          points: [
            [side * 0.205, 0.818, 0.365],
            [side * 0.240, 0.915, 0.348],
            [side * 0.265, 0.975, 0.335],
          ],
          radius: 0.0045,
          radialSegments: 8,
        }),
        "chrome"
      ),
      part(`${tag}_mirror_housing`, cylinder({ radius: 0.044, height: 0.014, segments: 18 }), "chrome", {
        pos: [side * 0.268, 0.992, 0.330],
        rot: [Math.PI / 2 - 0.15, -side * 0.22, 0],
      }),
      part(`${tag}_mirror_glass`, cylinder({ radius: 0.039, height: 0.004, segments: 18 }), "aluminium", {
        pos: [side * 0.267, 0.992, 0.323],
        rot: [Math.PI / 2 - 0.15, -side * 0.22, 0],
      }),
    ]);
  };

  return group("handlebars", [
    makeClipOnSide(1),
    makeClipOnSide(-1),
    // Right-side front brake master cylinder reservoir
    part("master_cylinder", box({ size: [0.032, 0.030, 0.042], bevel: 0.004 }), "engineAlloy", {
      pos: [0.195, 0.828, 0.375],
    }),
    // Front brake cable sweeping from right lever down to front drum brake arm
    part(
      "cable_front_brake",
      tube({
        points: [
          [0.205, 0.798, 0.390],
          [0.145, 0.700, 0.485],
          [0.115, 0.545, 0.565],
          [0.088, 0.420, 0.620],
          [0.052, 0.365, 0.650],
        ],
        radius: 0.0036,
        radialSegments: 6,
      }),
      "rubber"
    ),
    // Clutch cable sweeping from left lever down to engine crankcase
    part(
      "cable_clutch",
      tube({
        points: [
          [-0.205, 0.798, 0.390],
          [-0.145, 0.725, 0.440],
          [-0.110, 0.585, 0.345],
          [-0.105, 0.440, 0.185],
          [-0.102, 0.365, 0.050],
        ],
        radius: 0.0036,
        radialSegments: 6,
      }),
      "rubber"
    ),
  ]);
}

// Helper: build the sculpted teardrop café racer fuel tank with cream stripe, cap & rubber knee pads
function buildFuelTank() {
  // Loft elliptical sections from rear seat junction (z = -0.22) to wide front shoulders (z = +0.34)
  const tankStations: { z: number; rx: number; ryTop: number; ryBot: number; yMid: number }[] = [
    { z: -0.22, rx: 0.085, ryTop: 0.062, ryBot: 0.032, yMid: 0.755 },
    { z: -0.14, rx: 0.112, ryTop: 0.095, ryBot: 0.048, yMid: 0.775 },
    { z: -0.02, rx: 0.132, ryTop: 0.125, ryBot: 0.062, yMid: 0.792 },
    { z: 0.12, rx: 0.156, ryTop: 0.142, ryBot: 0.072, yMid: 0.805 },
    { z: 0.25, rx: 0.148, ryTop: 0.128, ryBot: 0.068, yMid: 0.808 },
    { z: 0.34, rx: 0.098, ryTop: 0.084, ryBot: 0.048, yMid: 0.804 },
    { z: 0.39, rx: 0.045, ryTop: 0.038, ryBot: 0.024, yMid: 0.798 },
  ];

  const ringCount = 16;
  const sections = tankStations.map(({ z, rx, ryTop, ryBot, yMid }) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * TAU;
      const sx = Math.cos(a) * rx;
      const sinA = Math.sin(a);
      const sy = yMid + (sinA >= 0 ? sinA * ryTop : sinA * ryBot);
      pts.push([sx, sy]);
    }
    return { z, points: pts };
  });

  // Cream racing stripe ribbon slightly lifted above tank crown
  const stripeSections = tankStations.slice(0, -1).map(({ z, ryTop, yMid }) => {
    const topY = yMid + ryTop + 0.0025;
    return {
      z,
      points: [
        [-0.026, topY - 0.005],
        [-0.026, topY],
        [0.026, topY],
        [0.026, topY - 0.005],
      ],
    };
  });

  const makeKneePad = (side: number) =>
    part(
      side > 0 ? "tank_knee_pad_r" : "tank_knee_pad_l",
      box({ size: [0.022, 0.076, 0.165], bevel: 0.009 }),
      "rubber",
      {
        pos: [side * 0.118, 0.782, -0.015],
        rot: [0.04, side * 0.14, side * -0.12],
      }
    );

  return group("fuel_tank", [
    part("tank_body", loft({ sections, cap: true }), "racingGreen"),
    part("tank_cream_stripe", loft({ sections: stripeSections, cap: true }), "creamStripe"),
    // Chrome Monza filler cap on top of tank
    part("tank_cap_base", cylinder({ radius: 0.032, height: 0.016, segments: 18 }), "chrome", {
      pos: [0, 0.946, 0.165],
    }),
    part("tank_cap_lid", cylinder({ radius: 0.028, height: 0.014, segments: 18 }), "chrome", {
      pos: [0, 0.958, 0.165],
    }),
    part("tank_cap_tab", box({ size: [0.016, 0.008, 0.048], bevel: 0.002 }), "chrome", {
      pos: [0, 0.967, 0.165],
    }),
    // Black rubber knee pads on both sides
    makeKneePad(1),
    makeKneePad(-1),
    // Fuel petcock under left side of tank
    part("tank_petcock", cylinder({ radius: 0.012, height: 0.034, segments: 10 }), "aluminium", {
      pos: [-0.078, 0.708, -0.05],
    }),
    part("tank_badge_r", box({ size: [0.006, 0.024, 0.082], bevel: 0.002 }), "creamStripe", {
      pos: [0.152, 0.822, 0.175],
      rot: [0, -0.08, 0],
    }),
    part("tank_badge_l", box({ size: [0.006, 0.024, 0.082], bevel: 0.002 }), "creamStripe", {
      pos: [-0.152, 0.822, 0.175],
      rot: [0, 0.08, 0],
    }),
  ]);
}

// Helper: build slim café leather seat flowing into rounded racing-green tail cowl
function buildCafeSeat() {
  // Tuck-and-roll pleat ribs merged along top of leather seat
  const pleatGeoms = [];
  for (let i = 0; i < 6; i++) {
    pleatGeoms.push(
      transformGeometry(box({ size: [0.202, 0.014, 0.036], bevel: 0.005 }), {
        pos: [0, 0.794, -0.255 - i * 0.046],
      })
    );
  }

  // Sculpted café hump tail cowl loft
  const humpStations = [
    { z: -0.52, rx: 0.116, ry: 0.055 },
    { z: -0.59, rx: 0.112, ry: 0.105 },
    { z: -0.68, rx: 0.098, ry: 0.108 },
    { z: -0.76, rx: 0.072, ry: 0.082 },
    { z: -0.82, rx: 0.032, ry: 0.042 },
  ];
  const humpSections = humpStations.map(({ z, rx, ry }) => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI; // upper dome arch only
      pts.push([Math.cos(a) * rx, 0.735 + Math.sin(a) * ry]);
    }
    return { z, points: pts };
  });

  const tailStripe = humpStations.slice(0, -1).map(({ z, ry }) => ({
    z,
    points: [
      [-0.022, 0.735 + ry - 0.002],
      [-0.022, 0.735 + ry + 0.003],
      [0.022, 0.735 + ry + 0.003],
      [0.022, 0.735 + ry - 0.002],
    ],
  }));

  return group("cafe_seat", [
    // Dark metal seat pan / base
    part("seat_base_pan", box({ size: [0.228, 0.024, 0.59], bevel: 0.008 }), "engineAlloy", {
      pos: [0, 0.728, -0.50],
    }),
    // Chrome trim strip wrapping under the seat edge
    part("seat_trim_r", tube({ points: [[0.116, 0.730, -0.22], [0.116, 0.730, -0.74]], radius: 0.006, radialSegments: 8 }), "chrome"),
    part("seat_trim_l", tube({ points: [[-0.116, 0.730, -0.22], [-0.116, 0.730, -0.74]], radius: 0.006, radialSegments: 8 }), "chrome"),
    // Main slim padded leather seat cushion (top at y ~0.80 m)
    part("seat_leather_pad", box({ size: [0.214, 0.056, 0.34], bevel: 0.016 }), "leather", {
      pos: [0, 0.764, -0.375],
    }),
    // Stitched tuck-and-roll leather pleats
    part("seat_leather_pleats", mergeGeometries(pleatGeoms), "leather"),
    // Rounded racing green café hump tail cowl
    part("seat_tail_hump", loft({ sections: humpSections, cap: true }), "racingGreen"),
    part("seat_tail_stripe", loft({ sections: tailStripe, cap: true }), "creamStripe"),
  ]);
}

// Helper: build the parallel-twin finned engine, carbs, exhaust headers & megaphone muffler
function buildEngineAndExhaust() {
  const buildCylinderBank = (side: number, tag: string) => {
    const finGeoms = [];
    for (let i = 0; i < 8; i++) {
      finGeoms.push(
        transformGeometry(box({ size: [0.104, 0.007, 0.132], bevel: 0.0015 }), {
          pos: [0, -0.058 + i * 0.0165, 0],
        })
      );
    }
    return group(
      tag,
      [
        // Core cylinder barrel
        part(`${tag}_barrel`, cylinder({ radius: 0.044, height: 0.140, segments: 16 }), "engineAlloy"),
        // 8 thin horizontal cooling fins merged into one part
        part(`${tag}_fins`, mergeGeometries(finGeoms), "aluminium"),
        // Domed rocker/cylinder-head cover
        part(`${tag}_head_base`, box({ size: [0.102, 0.036, 0.126], bevel: 0.008 }), "aluminium", {
          pos: [0, 0.082, 0],
        }),
        part(`${tag}_head_dome`, box({ size: [0.090, 0.026, 0.108], bevel: 0.010 }), "chrome", {
          pos: [0, 0.104, 0],
        }),
        // Spark plug & rubber lead cap
        part(`${tag}_spark_plug`, cylinder({ radius: 0.008, height: 0.034, segments: 8 }), "rubber", {
          pos: [side * 0.034, 0.088, 0.058],
          rot: [0.55, 0, side * 0.35],
        }),
        // Carburettor body & chrome velocity stack behind cylinder
        part(`${tag}_carb_body`, cylinder({ radius: 0.026, height: 0.072, segments: 14 }), "aluminium", {
          pos: [0, 0.048, -0.115],
        }),
        part(`${tag}_carb_slide`, cylinder({ radius: 0.018, height: 0.032, segments: 12 }), "chrome", {
          pos: [0, 0.094, -0.115],
        }),
        part(`${tag}_velocity_stack`, cylinder({ radiusTop: 0.029, radiusBottom: 0.017, height: 0.056, segments: 16 }), "chrome", {
          pos: [0, 0.048, -0.168],
          rot: [-Math.PI / 2, 0, 0],
        }),
      ],
      { pos: [side * 0.068, 0.505, 0.105], rot: [0.12, 0, 0] }
    );
  };

  return group("engine_assembly", [
    // Lower crankcase block
    part("crankcase_core", box({ size: [0.220, 0.175, 0.320], bevel: 0.022 }), "engineAlloy", {
      pos: [0, 0.355, 0.055],
    }),
    // Lower oil sump pan with cooling ribs
    part("oil_sump", box({ size: [0.195, 0.048, 0.255], bevel: 0.010 }), "engineAlloy", {
      pos: [0, 0.260, 0.060],
    }),
    // Right-side sculpted clutch cover + bolts
    part("cover_clutch_r", cylinder({ radius: 0.088, height: 0.046, segments: 24 }), "aluminium", {
      pos: [0.120, 0.345, -0.025],
      rot: [0, 0, Math.PI / 2],
    }),
    part("cover_timing_r", cylinder({ radius: 0.058, height: 0.036, segments: 20 }), "chrome", {
      pos: [0.118, 0.352, 0.135],
      rot: [0, 0, Math.PI / 2],
    }),
    // Left-side alternator/primary chaincase cover
    part("cover_primary_l", box({ size: [0.052, 0.135, 0.265], bevel: 0.022 }), "aluminium", {
      pos: [-0.116, 0.348, 0.035],
    }),
    // Twin finned cylinders & carbs
    buildCylinderBank(1, "cyl_right"),
    buildCylinderBank(-1, "cyl_left"),
    // Oil tank & battery box tucked under seat in frame triangle
    part("oil_tank", box({ size: [0.145, 0.150, 0.130], bevel: 0.018 }), "engineAlloy", {
      pos: [0.00, 0.595, -0.225],
    }),
    part("oil_tank_cap", cylinder({ radius: 0.016, height: 0.022, segments: 12 }), "chrome", {
      pos: [0.045, 0.678, -0.215],
    }),
    part("battery_box", box({ size: [0.135, 0.135, 0.095], bevel: 0.008 }), "rubber", {
      pos: [0, 0.565, -0.355],
    }),
    part("battery_strap", box({ size: [0.142, 0.022, 0.102], bevel: 0.003 }), "chrome", {
      pos: [0, 0.565, -0.355],
    }),
    // Sweeping chrome exhaust header (right cylinder)
    part(
      "exhaust_header_r",
      tube({
        points: [
          [0.068, 0.525, 0.165],
          [0.105, 0.495, 0.295],
          [0.125, 0.370, 0.335],
          [0.142, 0.255, 0.235],
          [0.152, 0.240, 0.025],
          [0.155, 0.252, -0.240],
        ],
        radius: 0.021,
        radialSegments: 12,
      }),
      "chrome"
    ),
    // Sweeping chrome exhaust header (left cylinder merging into 2-into-1 collector)
    part(
      "exhaust_header_l",
      tube({
        points: [
          [-0.068, 0.525, 0.165],
          [-0.102, 0.495, 0.295],
          [-0.118, 0.355, 0.325],
          [-0.088, 0.242, 0.225],
          [0.055, 0.238, 0.045],
          [0.150, 0.250, -0.220],
        ],
        radius: 0.020,
        radialSegments: 12,
      }),
      "chrome"
    ),
    // Exhaust flange collars at cylinder heads
    part("exhaust_collar_r", cylinder({ radius: 0.032, height: 0.018, segments: 12 }), "aluminium", {
      pos: [0.068, 0.525, 0.172],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("exhaust_collar_l", cylinder({ radius: 0.032, height: 0.018, segments: 12 }), "aluminium", {
      pos: [-0.068, 0.525, 0.172],
      rot: [Math.PI / 2, 0, 0],
    }),
    // Single right-side chrome megaphone muffler (slightly upswept)
    group(
      "megaphone_muffler",
      [
        part(
          "muffler_body",
          lathe({
            profile: [
              [0.023, -0.26],
              [0.027, -0.20],
              [0.046, 0.06],
              [0.054, 0.19],
              [0.040, 0.27],
              [0.024, 0.28],
            ],
            segments: 20,
          }),
          "chrome",
          { rot: [-Math.PI / 2, 0, 0] }
        ),
        part("muffler_baffle", cylinder({ radius: 0.023, height: 0.018, segments: 14 }), "engineAlloy", {
          pos: [0, 0, -0.275],
          rot: [Math.PI / 2, 0, 0],
        }),
        part("muffler_clamp_band", torus({ radius: 0.046, tube: 0.005, radialSegments: 8, tubularSegments: 18 }), "engineAlloy", {
          pos: [0, 0, -0.05],
          rot: [Math.PI / 2, 0, 0],
        }),
      ],
      { pos: [0.165, 0.288, -0.505], rot: [0.14, 0, 0] }
    ),
    // Left-side chain guard and drive chain upper/lower runs
    part("chain_guard", box({ size: [0.028, 0.046, 0.520], bevel: 0.006 }), "aluminium", {
      pos: [-0.092, 0.415, -0.44],
      rot: [-0.06, 0, 0],
    }),
    part("chain_upper", box({ size: [0.012, 0.016, 0.585], bevel: 0.002 }), "engineAlloy", {
      pos: [-0.088, 0.402, -0.41],
      rot: [-0.06, 0, 0],
    }),
    part("chain_lower", box({ size: [0.012, 0.016, 0.585], bevel: 0.002 }), "engineAlloy", {
      pos: [-0.088, 0.228, -0.41],
      rot: [0.06, 0, 0],
    }),
    // Right-side kick-start lever
    part(
      "kickstart_arm",
      tube({
        points: [
          [0.148, 0.340, -0.10],
          [0.185, 0.385, -0.145],
          [0.185, 0.520, -0.155],
          [0.215, 0.525, -0.155],
        ],
        radius: 0.008,
        radialSegments: 8,
      }),
      "chrome"
    ),
    part("kickstart_rubber", cylinder({ radius: 0.011, height: 0.056, segments: 10 }), "rubber", {
      pos: [0.222, 0.525, -0.155],
      rot: [0, 0, Math.PI / 2],
    }),
  ]);
}

// Helper: build the double-cradle tubular frame, swingarm, twin coil-spring shocks & rear fender/tail-light
function buildFrameAndRear() {
  const makeShock = (side: number) => {
    const tag = side > 0 ? "shock_r" : "shock_l";
    const coils = [];
    for (let i = 0; i < 10; i++) {
      coils.push(
        transformGeometry(torus({ radius: 0.025, tube: 0.0055, radialSegments: 6, tubularSegments: 16 }), {
          pos: [0, -0.105 + i * 0.024, 0],
        })
      );
    }
    return group(
      tag,
      [
        // Upper eye mount & cap
        part(`${tag}_top_eye`, cylinder({ radius: 0.016, height: 0.022, segments: 12 }), "chrome", {
          pos: [0, 0.165, 0],
          rot: [0, 0, Math.PI / 2],
        }),
        part(`${tag}_top_cup`, cylinder({ radius: 0.026, height: 0.042, segments: 14 }), "chrome", {
          pos: [0, 0.132, 0],
        }),
        // Inner damper tube
        part(`${tag}_damper`, cylinder({ radius: 0.014, height: 0.30, segments: 12 }), "engineAlloy", {
          pos: [0, 0, 0],
        }),
        // Chrome coil spring rings
        part(`${tag}_spring`, mergeGeometries(coils), "chrome"),
        // Lower clevis eye
        part(`${tag}_bot_eye`, cylinder({ radius: 0.015, height: 0.022, segments: 12 }), "chrome", {
          pos: [0, -0.165, 0],
          rot: [0, 0, Math.PI / 2],
        }),
      ],
      { pos: [side * 0.122, 0.525, -0.605], rot: [0.42, 0, 0] }
    );
  };

  return group("frame_and_rear", [
    // Steering head neck tube
    part("frame_head_tube", cylinder({ radius: 0.027, height: 0.165, segments: 16 }), "engineAlloy", {
      pos: [0, 0.785, 0.385],
      rot: [-0.464, 0, 0],
    }),
    // Main central backbone tube under tank to seat
    part(
      "frame_backbone",
      tube({
        points: [
          [0, 0.815, 0.375],
          [0, 0.750, 0.08],
          [0, 0.705, -0.22],
        ],
        radius: 0.020,
        radialSegments: 10,
      }),
      "engineAlloy"
    ),
    // Twin cradle downtubes wrapping around the engine
    part(
      "frame_cradle_r",
      tube({
        points: [
          [0.018, 0.730, 0.355],
          [0.095, 0.560, 0.310],
          [0.105, 0.275, 0.205],
          [0.105, 0.255, -0.145],
          [0.108, 0.395, -0.185],
          [0.108, 0.695, -0.215],
        ],
        radius: 0.0155,
        radialSegments: 10,
      }),
      "engineAlloy"
    ),
    part(
      "frame_cradle_l",
      tube({
        points: [
          [-0.018, 0.730, 0.355],
          [-0.095, 0.560, 0.310],
          [-0.105, 0.275, 0.205],
          [-0.105, 0.255, -0.145],
          [-0.108, 0.395, -0.185],
          [-0.108, 0.695, -0.215],
        ],
        radius: 0.0155,
        radialSegments: 10,
      }),
      "engineAlloy"
    ),
    // Twin seat subframe rails looping around the rear tail
    part(
      "frame_subframe_r",
      tube({
        points: [
          [0.108, 0.705, -0.215],
          [0.112, 0.708, -0.52],
          [0.098, 0.708, -0.78],
          [0, 0.708, -0.825],
        ],
        radius: 0.014,
        radialSegments: 10,
      }),
      "engineAlloy"
    ),
    part(
      "frame_subframe_l",
      tube({
        points: [
          [-0.108, 0.705, -0.215],
          [-0.112, 0.708, -0.52],
          [-0.098, 0.708, -0.78],
          [0, 0.708, -0.825],
        ],
        radius: 0.014,
        radialSegments: 10,
      }),
      "engineAlloy"
    ),
    // Rear diagonal frame struts
    part("frame_strut_r", tube({ points: [[0.108, 0.395, -0.185], [0.112, 0.700, -0.500]], radius: 0.013, radialSegments: 8 }), "engineAlloy"),
    part("frame_strut_l", tube({ points: [[-0.108, 0.395, -0.185], [-0.112, 0.700, -0.500]], radius: 0.013, radialSegments: 8 }), "engineAlloy"),
    // Tubular swingarm pivoting back to rear wheel axle
    part("swingarm_pivot", cylinder({ radius: 0.022, height: 0.25, segments: 12 }), "engineAlloy", {
      pos: [0, 0.335, -0.185],
      rot: [0, 0, Math.PI / 2],
    }),
    part("swingarm_arm_r", tube({ points: [[0.108, 0.335, -0.185], [0.110, 0.315, -0.70]], radius: 0.018, radialSegments: 10 }), "engineAlloy"),
    part("swingarm_arm_l", tube({ points: [[-0.108, 0.335, -0.185], [-0.110, 0.315, -0.70]], radius: 0.018, radialSegments: 10 }), "engineAlloy"),
    // Twin rear coil-spring shock absorbers
    makeShock(1),
    makeShock(-1),
    // Short aluminium rear fender hugging rear wheel
    group(
      "rear_fender_group",
      [
        part("rear_fender", buildFenderArc(REAR_OUTER_R + 0.018, 0.136, 0.014, 118, 178, 14), "aluminium"),
      ],
      { pos: [0, REAR_OUTER_R, REAR_Z] }
    ),
    // Chrome tail-light housing & emissive red lens
    part("taillight_stalk", box({ size: [0.044, 0.026, 0.056], bevel: 0.004 }), "chrome", {
      pos: [0, 0.706, -0.845],
    }),
    part("taillight_housing", cylinder({ radius: 0.028, height: 0.042, segments: 16 }), "chrome", {
      pos: [0, 0.712, -0.865],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("taillight_lens", cylinder({ radius: 0.024, height: 0.016, segments: 16 }), "redAccent", {
      pos: [0, 0.712, -0.892],
      rot: [Math.PI / 2, 0, 0],
    }),
    // Empty licence-plate bracket below tail-light
    part("plate_bracket", box({ size: [0.165, 0.105, 0.006], bevel: 0.0015 }), "engineAlloy", {
      pos: [0, 0.625, -0.902],
      rot: [0.35, 0, 0],
    }),
    part("plate_bolts", mergeGeometries([
      transformGeometry(cylinder({ radius: 0.005, height: 0.012, segments: 8 }), { pos: [-0.064, 0.655, -0.916], rot: [Math.PI / 2 + 0.35, 0, 0] }),
      transformGeometry(cylinder({ radius: 0.005, height: 0.012, segments: 8 }), { pos: [0.064, 0.655, -0.916], rot: [Math.PI / 2 + 0.35, 0, 0] }),
    ]), "chrome"),
    // Small rear chrome turn signals
    part("signal_rear_stalk_r", cylinder({ radius: 0.0055, height: 0.050, segments: 8 }), "chrome", {
      pos: [0.102, 0.695, -0.825],
      rot: [0, 0, Math.PI / 2],
    }),
    part("signal_rear_body_r", cylinder({ radius: 0.018, height: 0.032, segments: 12 }), "chrome", {
      pos: [0.130, 0.695, -0.825],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("signal_rear_lens_r", sphere({ radius: 0.016, widthSegments: 8, heightSegments: 6 }), "creamStripe", {
      pos: [0.130, 0.695, -0.840],
      scale: [1, 1, 0.6],
    }),
    part("signal_rear_stalk_l", cylinder({ radius: 0.0055, height: 0.050, segments: 8 }), "chrome", {
      pos: [-0.102, 0.695, -0.825],
      rot: [0, 0, Math.PI / 2],
    }),
    part("signal_rear_body_l", cylinder({ radius: 0.018, height: 0.032, segments: 12 }), "chrome", {
      pos: [-0.130, 0.695, -0.825],
      rot: [Math.PI / 2, 0, 0],
    }),
    part("signal_rear_lens_l", sphere({ radius: 0.016, widthSegments: 8, heightSegments: 6 }), "creamStripe", {
      pos: [-0.130, 0.695, -0.840],
      scale: [1, 1, 0.6],
    }),
  ]);
}

// Helper: build footpegs, gear shift lever, rear brake pedal & folded side stand
function buildFootControls() {
  return group("foot_controls", [
    // Right rearset footpeg bracket & rubber peg
    part("peg_mount_r", box({ size: [0.018, 0.032, 0.068], bevel: 0.003 }), "aluminium", {
      pos: [0.135, 0.340, -0.250],
    }),
    part("peg_rubber_r", cylinder({ radius: 0.014, height: 0.088, segments: 10 }), "rubber", {
      pos: [0.184, 0.340, -0.255],
      rot: [0, 0, Math.PI / 2],
    }),
    part("peg_cap_r", sphere({ radius: 0.014, widthSegments: 8, heightSegments: 6 }), "chrome", {
      pos: [0.228, 0.340, -0.255],
    }),
    // Left rearset footpeg bracket & rubber peg
    part("peg_mount_l", box({ size: [0.018, 0.032, 0.068], bevel: 0.003 }), "aluminium", {
      pos: [-0.135, 0.340, -0.250],
    }),
    part("peg_rubber_l", cylinder({ radius: 0.014, height: 0.088, segments: 10 }), "rubber", {
      pos: [-0.184, 0.340, -0.255],
      rot: [0, 0, Math.PI / 2],
    }),
    part("peg_cap_l", sphere({ radius: 0.014, widthSegments: 8, heightSegments: 6 }), "chrome", {
      pos: [-0.228, 0.340, -0.255],
    }),
    // Right rear brake pedal arm & pad
    part(
      "rear_brake_pedal",
      tube({
        points: [
          [0.146, 0.330, -0.240],
          [0.165, 0.318, -0.140],
          [0.185, 0.328, -0.115],
        ],
        radius: 0.0065,
        radialSegments: 8,
      }),
      "chrome"
    ),
    part("rear_brake_pad", box({ size: [0.032, 0.009, 0.024], bevel: 0.002 }), "rubber", {
      pos: [0.194, 0.328, -0.115],
    }),
    // Left gear shift lever & rubber toe peg
    part(
      "shift_lever",
      tube({
        points: [
          [-0.146, 0.330, -0.240],
          [-0.162, 0.325, -0.145],
          [-0.198, 0.328, -0.135],
        ],
        radius: 0.006,
        radialSegments: 8,
      }),
      "chrome"
    ),
    part("shift_toe_peg", cylinder({ radius: 0.009, height: 0.038, segments: 8 }), "rubber", {
      pos: [-0.205, 0.328, -0.135],
      rot: [0, 0, Math.PI / 2],
    }),
    // Folded side stand tucked under left lower frame cradle
    part(
      "side_stand_arm",
      tube({
        points: [
          [-0.125, 0.245, -0.055],
          [-0.155, 0.215, -0.195],
          [-0.165, 0.205, -0.320],
        ],
        radius: 0.0095,
        radialSegments: 8,
      }),
      "engineAlloy"
    ),
    part("side_stand_foot", box({ size: [0.034, 0.008, 0.044], bevel: 0.002 }), "engineAlloy", {
      pos: [-0.168, 0.205, -0.332],
    }),
  ]);
}

export default defineAsset({
  name: "cafe_racer",
  title: "Café Racer Motorcycle",
  description:
    "1970s British-inspired café racer motorcycle featuring wire-spoked wheels, raked chrome forks, clip-on handlebars with mirrors and cables, teardrop racing green tank with cream stripe and knee pads, parallel-twin finned engine with velocity stacks and 2-into-1 megaphone exhaust, twin coil shocks, leather tuck-and-roll seat with hump tail, and emissive red tail-light.",
  units: "meters",
  background: "#11161c",
  palette: {
    racingGreen: {
      color: "#153d2e",
      roughness: 0.30,
      metallic: 0.14,
      texture: "paint",
      maps: { albedo: "paint", normal: "paint", orm: "paint" },
      mapSize: 512,
    },
    creamStripe: {
      color: "#eadcbe",
      roughness: 0.34,
      metallic: 0.06,
      texture: "paint",
    },
    chrome: {
      color: "#e4eaef",
      roughness: 0.10,
      metallic: 0.96,
      texture: "metal",
    },
    aluminium: {
      color: "#aeb4b8",
      roughness: 0.26,
      metallic: 0.90,
      texture: "metal",
    },
    engineAlloy: {
      color: "#2b2e33",
      roughness: 0.40,
      metallic: 0.88,
      texture: "metal",
      maps: { albedo: "metal", normal: "metal", orm: "metal" },
      mapSize: 512,
    },
    rubber: {
      color: "#111111",
      roughness: 0.88,
      metallic: 0,
    },
    leather: {
      color: "#502c18",
      roughness: 0.78,
      metallic: 0,
      texture: "leather",
      maps: { albedo: "leather", normal: "leather", orm: "leather" },
      mapSize: 512,
    },
    redAccent: {
      color: "#b03324",
      roughness: 0.28,
      metallic: 0.05,
      emissive: "#ff3a20",
      emissiveStrength: 1.0,
    },
  },
  budget: {
    triangles: 90000,
    bytes: 4000000,
    parts: 280,
  },
  views: {
    hero: { eye: [2.25, 1.05, 2.05], target: [0, 0.54, 0.04], fov: 36 },
    side: { eye: [3.4, 0.75, 0], target: [0, 0.55, 0], fov: 38 },
  },
  build: () => [
    group("root", [
      buildWheel("rear_wheel", REAR_Z, REAR_MAJOR_R, REAR_OUTER_R, false),
      buildWheel("front_wheel", FRONT_Z, FRONT_MAJOR_R, FRONT_OUTER_R, true),
      buildFrontEnd(),
      buildHandlebars(),
      buildFuelTank(),
      buildCafeSeat(),
      buildEngineAndExhaust(),
      buildFrameAndRear(),
      buildFootControls(),
    ]),
  ],
});