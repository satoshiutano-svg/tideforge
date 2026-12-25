// Phase 2 hard-surface gear kit: tactical vest, pouches, belt, helmet (SDF
// shell), assault backpack, rifle, knee pads, combat boots (SDF) plus reusable
// straps, buckles, zippers and MOLLE webbing. Every builder is pure code,
// deterministic, and returns named KitPieces with palette material hints.
// Coordinates are metres, +Y up, front +Z unless noted in the doc comment.

import type { Geometry } from "./geometry.ts";
import {
  box,
  cylinder,
  ensureGeometryUv,
  mergeGeometries,
  smoothNormals,
  sphere,
  torus,
  transformGeometry,
  tube,
} from "./geometry.ts";
import { buildGeometry, mirrorGeometry, solidifyGeometry } from "./mesh-ops.ts";
import { TAU, type Vec3 } from "./core.ts";
import { sweepCurve } from "./kits.ts";
import { garmentTube } from "./character.ts";
import {
  sdBox,
  sdCapsule,
  sdEllipsoid,
  sdfMesh,
  sdfSmoothIntersect,
  sdfSmoothUnion,
  sdSphere,
} from "./sdf.ts";

/** One named part of a gear kit with a suggested palette material key. */
export interface KitPiece {
  name: string;
  geometry: Geometry;
  material?: string;
}

function piece(name: string, geometry: Geometry, material?: string): KitPiece {
  if (!geometry || geometry.indices.length === 0) throw new Error(`gear: piece "${name}" has empty geometry`);
  return { name, geometry, material };
}

function mergeAll(gs: Geometry[]): Geometry {
  if (gs.length === 0) throw new Error("gear: cannot merge an empty geometry list");
  return gs.length === 1 ? gs[0] : mergeGeometries(gs);
}

function at(g: Geometry, pos?: Vec3, rot?: Vec3, scale?: number | Vec3): Geometry {
  return transformGeometry(g, { pos, rot, scale });
}

function rbox(w: number, h: number, d: number, bevel = 0): Geometry {
  return box({ size: [w, h, d], bevel });
}

/** Place a geometry built around the origin into an orthonormal basis (columns xa, ya, za). */
function placeBasis(g: Geometry, origin: Vec3, xa: Vec3, ya: Vec3, za: Vec3): Geometry {
  const uv = ensureGeometryUv(g);
  const srcP = g.positions, srcN = g.normals;
  const P = new Float32Array(srcP.length), N = new Float32Array(srcN.length);
  for (let i = 0; i < srcP.length; i += 3) {
    const x = srcP[i], y = srcP[i + 1], z = srcP[i + 2];
    P[i] = origin[0] + xa[0] * x + ya[0] * y + za[0] * z;
    P[i + 1] = origin[1] + xa[1] * x + ya[1] * y + za[1] * z;
    P[i + 2] = origin[2] + xa[2] * x + ya[2] * y + za[2] * z;
    const nx = srcN[i], ny = srcN[i + 1], nz = srcN[i + 2];
    N[i] = xa[0] * nx + ya[0] * ny + za[0] * nz;
    N[i + 1] = xa[1] * nx + ya[1] * ny + za[1] * nz;
    N[i + 2] = xa[2] * nx + ya[2] * ny + za[2] * nz;
  }
  return { positions: P, normals: N, indices: new Uint32Array(g.indices), uv: new Float32Array(uv) };
}

function assertFinitePositive(v: unknown, label: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || !(v > 0)) throw new Error(`gear: ${label} must be a positive finite number`);
  return v;
}

function assertNonNegative(v: unknown, label: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new Error(`gear: ${label} must be a finite number >= 0`);
  return v;
}

function assertPoints(points: unknown, label: string, min = 2): Vec3[] {
  if (!Array.isArray(points) || points.length < min) throw new Error(`gear: ${label} needs at least ${min} points`);
  const out: Vec3[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Array.isArray(p) || p.length !== 3 || !p.every((n) => typeof n === "number" && Number.isFinite(n))) {
      throw new Error(`gear: ${label} point ${i} must be three finite numbers`);
    }
    out.push([p[0], p[1], p[2]]);
  }
  return out;
}

/** Local frame along a curve: tangent T, normal N (aligned with `up`), binormal B = T x N. */
function frameAt(p: Vec3, t: Vec3, up: Vec3): { N: Vec3; B: Vec3; T: Vec3 } {
  const tl = Math.hypot(t[0], t[1], t[2]);
  const T: Vec3 = tl > 1e-12 ? [t[0] / tl, t[1] / tl, t[2] / tl] : [0, 0, 1];
  const d = up[0] * T[0] + up[1] * T[1] + up[2] * T[2];
  let nx = up[0] - T[0] * d, ny = up[1] - T[1] * d, nz = up[2] - T[2] * d;
  let nl = Math.hypot(nx, ny, nz);
  if (nl < 1e-6) {
    const alt: Vec3 = Math.abs(T[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1];
    const da = alt[0] * T[0] + alt[1] * T[1] + alt[2] * T[2];
    nx = alt[0] - T[0] * da; ny = alt[1] - T[1] * da; nz = alt[2] - T[2] * da;
    nl = Math.hypot(nx, ny, nz) || 1;
  }
  const N: Vec3 = [nx / nl, ny / nl, nz / nl];
  const B: Vec3 = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]];
  void p;
  return { N, B, T };
}

// ---------------------------------------------------------------------------
// Straps, buckles, zippers, MOLLE
// ---------------------------------------------------------------------------

export interface StrapOptions {
  /** Strap width in metres (default 0.035). */
  width?: number;
  /** Strap thickness in metres (default 0.005). */
  thickness?: number;
  /** Initial surface normal hint (default [0, 0, 1]). */
  up?: Vec3;
  closed?: boolean;
  taper?: [number, number];
}

/** Webbing strap swept along a polyline as a solid rectangular ribbon. */
export function strap(points: Vec3[], opts: StrapOptions = {}): Geometry {
  const pts = assertPoints(points, "strap points");
  const width = assertFinitePositive(opts.width ?? 0.035, "strap width");
  const thickness = assertFinitePositive(opts.thickness ?? 0.005, "strap thickness");
  const up = opts.up ?? [0, 0, 1];
  if (!Array.isArray(up) || up.length !== 3 || !up.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error("gear: strap up must be three finite numbers");
  }
  return sweepCurve(pts, { width, thickness, up: [up[0], up[1], up[2]], closed: opts.closed, taper: opts.taper });
}

export interface BuckleOptions {
  /** Overall width along the strap in metres (default 0.038). */
  width?: number;
  /** Overall height across the strap in metres (default 0.03). */
  height?: number;
  /** Thickness along +Z in metres (default 0.011). */
  depth?: number;
  /** Edge bevel in metres (default 0.0025). */
  bevel?: number;
}

/** Side-release buckle frame lying in the XY plane, facing +Z (strap runs along X). */
export function buckle(opts: BuckleOptions = {}): Geometry {
  const w = assertFinitePositive(opts.width ?? 0.038, "buckle width");
  const h = assertFinitePositive(opts.height ?? 0.03, "buckle height");
  const d = assertFinitePositive(opts.depth ?? 0.011, "buckle depth");
  const b = assertNonNegative(opts.bevel ?? 0.0025, "buckle bevel");
  const barX = Math.max(0.003, w * 0.17);
  const barY = Math.max(0.003, h * 0.24);
  const bevel = Math.min(b, Math.min(barX, barY) * 0.4);
  const frame = mergeAll([
    at(rbox(w, barY, d, bevel), [0, h / 2 - barY / 2, 0]),
    at(rbox(w, barY, d, bevel), [0, -h / 2 + barY / 2, 0]),
    at(rbox(barX, Math.max(0.001, h - 2 * barY), d, bevel), [w / 2 - barX / 2, 0, 0]),
    at(rbox(barX, Math.max(0.001, h - 2 * barY), d, bevel), [-w / 2 + barX / 2, 0, 0]),
  ]);
  const latch = mergeAll([
    at(rbox(w * 0.24, h * 0.78, d * 0.82, bevel), [0, 0, d * 0.04]),
    at(rbox(w * 0.64, barY * 0.72, d * 0.9, bevel), [0, h * 0.18, d * 0.06]),
    at(rbox(w * 0.1, h * 0.5, d * 0.86, bevel), [-w * 0.34, 0, d * 0.02]),
    at(rbox(w * 0.1, h * 0.5, d * 0.86, bevel), [w * 0.34, 0, d * 0.02]),
  ]);
  return mergeAll([frame, latch]);
}

export interface ZipperOptions {
  /** Tape width in metres (default 0.02). */
  tapeWidth?: number;
  /** Tape thickness (default 0.002). */
  tapeThickness?: number;
  /** Include interlocking teeth (default true). */
  teeth?: boolean;
  /** Spacing between teeth along the path (default 0.006). */
  toothSpacing?: number;
  /** Include a slider + pull tab at the end of the path (default true). */
  slider?: boolean;
  /** Surface normal hint (default [0, 0, 1]). */
  up?: Vec3;
}

/**
 * Zipper along a polyline: fabric tape, alternating metal teeth and a slider
 * with pull tab at the final point. UVs are in metres along the tape.
 */
export function zipper(points: Vec3[], opts: ZipperOptions = {}): Geometry {
  const pts = assertPoints(points, "zipper points");
  const tapeW = assertFinitePositive(opts.tapeWidth ?? 0.02, "zipper tapeWidth");
  const tapeT = assertFinitePositive(opts.tapeThickness ?? 0.002, "zipper tapeThickness");
  const up = opts.up ?? [0, 0, 1];
  if (!Array.isArray(up) || up.length !== 3 || !up.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new Error("gear: zipper up must be three finite numbers");
  }
  const upV: Vec3 = [up[0], up[1], up[2]];
  const parts: Geometry[] = [sweepCurve(pts, { width: tapeW, thickness: tapeT, up: upV })];
  // Cumulative arc lengths.
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  }
  const total = cum[cum.length - 1];
  const sample = (s: number): { p: Vec3; t: Vec3 } => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const s0 = cum[i - 1], s1 = cum[i];
    const f = s1 > s0 ? Math.max(0, Math.min(1, (s - s0) / (s1 - s0))) : 0;
    const a = pts[i - 1], b = pts[i];
    const p: Vec3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    let t: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    if (cum.length > 2) {
      const ia = Math.max(0, i - 2), ib = Math.min(pts.length - 1, i + 1);
      t = [pts[ib][0] - pts[ia][0], pts[ib][1] - pts[ia][1], pts[ib][2] - pts[ia][2]];
    }
    return { p, t };
  };
  const toothSpacing = assertFinitePositive(opts.toothSpacing ?? 0.006, "zipper toothSpacing");
  if (opts.teeth !== false && total > 1e-6) {
    const count = Math.max(2, Math.floor(total / toothSpacing));
    const step = total / count;
    const toothH = step * 0.52;
    const toothW = tapeW * 0.34;
    const toothD = Math.max(0.0022, tapeT * 1.15);
    for (let i = 0; i < count; i++) {
      const s = (i + 0.5) * step;
      const { p, t } = sample(s);
      const f = frameAt(p, t, upV);
      const off = i % 2 === 0 ? toothW * 0.22 : -toothW * 0.22;
      const c: Vec3 = [
        p[0] + f.B[0] * off + f.N[0] * (tapeT * 0.5 + toothD * 0.4),
        p[1] + f.B[1] * off + f.N[1] * (tapeT * 0.5 + toothD * 0.4),
        p[2] + f.B[2] * off + f.N[2] * (tapeT * 0.5 + toothD * 0.4),
      ];
      const tooth = rbox(toothW, toothH, toothD, Math.min(0.0008, toothD * 0.25));
      parts.push(placeBasis(tooth, c, f.B, f.T, f.N));
    }
  }
  if (opts.slider !== false) {
    const { p, t } = sample(total);
    const f = frameAt(p, t, upV);
    const zc = tapeT * 0.5 + 0.004;
    const base: Vec3 = [p[0] + f.N[0] * zc, p[1] + f.N[1] * zc, p[2] + f.N[2] * zc];
    parts.push(placeBasis(rbox(0.013, 0.018, 0.008, 0.002), base, f.B, f.T, f.N));
    // Pull tab hanging past the end of the tape.
    const tabOrigin: Vec3 = [
      p[0] + f.T[0] * 0.016 + f.N[0] * (zc + 0.002),
      p[1] + f.T[1] * 0.016 + f.N[1] * (zc + 0.002),
      p[2] + f.T[2] * 0.016 + f.N[2] * (zc + 0.002),
    ];
    parts.push(placeBasis(rbox(0.009, 0.024, 0.003, 0.001), tabOrigin, f.B, f.T, f.N));
    const ringOrigin: Vec3 = [
      tabOrigin[0] + f.T[0] * 0.017,
      tabOrigin[1] + f.T[1] * 0.017,
      tabOrigin[2] + f.T[2] * 0.017,
    ];
    parts.push(placeBasis(torus({ radius: 0.005, tube: 0.0016, radialSegments: 6, tubularSegments: 14 }), ringOrigin, f.N, f.B, f.T));
  }
  return mergeAll(parts);
}

export interface MolleOptions {
  /** Panel width in metres. */
  width: number;
  /** Number of horizontal webbing rows (>= 1). */
  rows: number;
  /** Number of vertical stitch columns across each row (>= 2). */
  columns?: number;
  /** Vertical spacing between rows (default 0.038). */
  rowSpacing?: number;
  /** Webbing height of each row strip (default 0.015). */
  webbingWidth?: number;
  /** Webbing thickness (default 0.004). */
  thickness?: number;
}

/** MOLLE/PALS webbing panel in the XY plane facing +Z, top row starting at y = 0. */
export function molleWebbing(opts: MolleOptions): Geometry {
  const w = assertFinitePositive(opts.width, "molle width");
  const rows = opts.rows;
  if (!Number.isInteger(rows) || rows < 1 || rows > 24) throw new Error("gear: molle rows must be an integer between 1 and 24");
  const cols = opts.columns ?? Math.max(2, Math.round(w / 0.038));
  if (!Number.isInteger(cols) || cols < 2 || cols > 32) throw new Error("gear: molle columns must be an integer between 2 and 32");
  const spacing = assertFinitePositive(opts.rowSpacing ?? 0.038, "molle rowSpacing");
  const webW = assertFinitePositive(opts.webbingWidth ?? 0.015, "molle webbingWidth");
  const th = assertFinitePositive(opts.thickness ?? 0.004, "molle thickness");
  const parts: Geometry[] = [];
  for (let r = 0; r < rows; r++) {
    const y = -(r + 0.5) * spacing;
    parts.push(at(rbox(w, webW, th, 0.0008), [0, y, th / 2]));
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + (c + 0.5) * (w / cols);
      parts.push(at(rbox(0.005, webW, th + 0.0012, 0.0006), [x, y, th / 2 + 0.0006]));
    }
  }
  return mergeAll(parts);
}

// ---------------------------------------------------------------------------
// Magazine / utility pouches
// ---------------------------------------------------------------------------

export interface MagPouchOptions {
  /** Number of side-by-side pouches (default 1). */
  count?: number;
  /** Pouch width (default 0.072). */
  width?: number;
  /** Pouch body height (default 0.14). */
  height?: number;
  /** Pouch depth (default 0.034). */
  depth?: number;
  /** Gap between neighboring pouches (default 0.008). */
  gap?: number;
  /** Fabric material hint (default "fabric"). */
  material?: string;
}

function pouchPieces(prefix: string, opts: MagPouchOptions): KitPiece[] {
  const count = opts.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error("gear: magPouch count must be an integer between 1 and 8");
  const w = assertFinitePositive(opts.width ?? 0.072, "magPouch width");
  const h = assertFinitePositive(opts.height ?? 0.14, "magPouch height");
  const d = assertFinitePositive(opts.depth ?? 0.034, "magPouch depth");
  const gap = assertNonNegative(opts.gap ?? 0.008, "magPouch gap");
  const mat = opts.material ?? "fabric";
  const bodies: Geometry[] = [], flaps: Geometry[] = [], webs: Geometry[] = [], hardware: Geometry[] = [];
  const pitch = w + gap;
  for (let i = 0; i < count; i++) {
    const cx = (i - (count - 1) / 2) * pitch;
    bodies.push(at(rbox(w, h, d, Math.min(0.011, d * 0.32)), [cx, h / 2, 0]));
    flaps.push(at(rbox(w + 0.004, Math.min(0.042, h * 0.3), d + 0.004, Math.min(0.009, d * 0.26)), [cx, h - 0.011, 0.001], [0.07, 0, 0]));
    webs.push(at(rbox(w * 0.3, h * 0.42, 0.004, 0.0012), [cx, h * 0.66, d / 2 + 0.0055]));
    webs.push(at(rbox(w + 0.002, 0.015, d + 0.002, 0.002), [cx, h * 0.2, 0]));
    const bk = at(buckle({ width: w * 0.42, height: 0.019, depth: 0.009, bevel: 0.002 }), [cx, h * 0.63, d / 2 + 0.008]);
    hardware.push(bk);
  }
  return [
    piece(`${prefix}_body`, mergeAll(bodies), mat),
    piece(`${prefix}_flap`, mergeAll(flaps), mat),
    piece(`${prefix}_web`, mergeAll(webs), mat),
    piece(`${prefix}_buckles`, mergeAll(hardware), "polymer"),
  ];
}

/** Standalone row of closed flap mag/utility pouches; origin at bottom-centre, front +Z. */
export function magPouch(opts: MagPouchOptions = {}): KitPiece[] {
  return pouchPieces("mag_pouch", opts);
}

// ---------------------------------------------------------------------------
// Tactical vest (plate carrier + cummerbund + MOLLE + admin + mags + radio)
// ---------------------------------------------------------------------------

export interface TacticalVestOptions {
  /** Plate bag width (default 0.27). */
  plateWidth?: number;
  /** Front/back plate bag length (default 0.33). */
  plateLength?: number;
  /** Local Y of the plate bag tops (default 0.18). */
  topY?: number;
  /** Front inner surface Z (default 0.148). */
  frontZ?: number;
  /** Back inner surface Z (default 0.16). */
  backZ?: number;
  /** Number of mag pouches across the lower front (default 3). */
  magPouches?: number;
  /** MOLLE rows on the back plate (default 4). */
  molleRows?: number;
  /** Add the zippered admin pouch (default true). */
  adminPouch?: boolean;
  /** Add the left-side radio pouch + antenna (default true). */
  radio?: boolean;
  /** Cummerbund bottom ellipse radius along X (default 0.172). */
  waistRx?: number;
  /** Cummerbund bottom ellipse radius along Z (default 0.128). */
  waistRz?: number;
  /** Extra height added to the shoulder strap arc over the traps (default 0). */
  strapLift?: number;
}

/**
 * Plate carrier tactical vest. Origin at torso/chest centre (place at the
 * humanoid chest landmark), facing +Z. Returns ~16 named pieces: plate bags,
 * cummerbund, MOLLE, shoulder straps/pads, buckles, admin pouch, zipper,
 * radio, drag handle and mag pouches.
 */
export function tacticalVest(opts: TacticalVestOptions = {}): KitPiece[] {
  const pw = assertFinitePositive(opts.plateWidth ?? 0.27, "vest plateWidth");
  const pl = assertFinitePositive(opts.plateLength ?? 0.33, "vest plateLength");
  const topY = opts.topY ?? 0.18;
  const fz = opts.frontZ ?? 0.148;
  const bz = opts.backZ ?? 0.16;
  if (![topY, fz, bz].every((v) => typeof v === "number" && Number.isFinite(v))) throw new Error("gear: vest topY/frontZ/backZ must be finite");
  if (!(fz > 0) || !(bz > 0)) throw new Error("gear: vest frontZ/backZ must be positive distances");
  const mags = opts.magPouches ?? 3;
  if (!Number.isInteger(mags) || mags < 0 || mags > 6) throw new Error("gear: vest magPouches must be an integer between 0 and 6");
  const molleRows = opts.molleRows ?? 4;
  if (!Number.isInteger(molleRows) || molleRows < 1 || molleRows > 10) throw new Error("gear: vest molleRows must be an integer between 1 and 10");

  const wrx = assertFinitePositive(opts.waistRx ?? 0.172, "vest waistRx");
  const wrz = assertFinitePositive(opts.waistRz ?? 0.128, "vest waistRz");
  const lift = opts.strapLift ?? 0;
  if (typeof lift !== "number" || !Number.isFinite(lift) || Math.abs(lift) > 0.3) throw new Error("gear: vest strapLift must be finite and |lift| <= 0.3");

  const plateT = 0.042;
  const frontC = fz + plateT / 2;
  const backC = -(bz + plateT / 2);
  const frontOuter = fz + plateT;
  const backOuter = -(bz + plateT);
  const centerY = topY - pl / 2;

  const frontBag = at(rbox(pw, pl, plateT, 0.015), [0, centerY, frontC]);
  const backBag = at(rbox(pw, pl + 0.02, plateT, 0.015), [0, centerY - 0.01, backC]);

  // Cummerbund ring hugging the torso (seam rotated to the back, hidden by the back plate).
  const cumY0 = topY - pl + 0.005, cumY1 = topY - pl + 0.135;
  const cumProfile = [
    { y: cumY0, rx: wrx, rz: wrz },
    { y: cumY1, rx: wrx + 0.012, rz: wrz + 0.008 },
  ];
  const cummerbund = garmentTube({
    profile: cumProfile, segments: 44, arcStart: Math.PI, arcLength: TAU, thickness: 0.007,
  });
  const cumBands: Geometry[] = [];
  for (let r = 0; r < 3; r++) {
    const y = cumY0 + 0.02 + r * 0.042;
    cumBands.push(garmentTube({
      profile: [
        { y: y - 0.008, rx: wrx + 0.005 + r * 0.004, rz: wrz + 0.004 + r * 0.003 },
        { y: y + 0.008, rx: wrx + 0.006 + r * 0.004, rz: wrz + 0.005 + r * 0.003 },
      ],
      segments: 44, arcStart: Math.PI, arcLength: TAU,
    }));
  }
  // Stitch tacks around the cummerbund bands (small raised boxes on the sides/back).
  const tacks: Geometry[] = [];
  for (let r = 0; r < 3; r++) {
    const y = cumY0 + 0.02 + r * 0.042;
    const rx = wrx + 0.005 + r * 0.004, rz = wrz + 0.004 + r * 0.003;
    for (let i = 0; i < 12; i++) {
      const th = Math.PI + (i / 12) * TAU;
      const x = rx * Math.sin(th), z = rz * Math.cos(th);
      if (Math.abs(x) < pw / 2 + 0.012) continue; // hidden behind plates or on the front
      tacks.push(at(rbox(0.007, 0.018, 0.005, 0.001), [x, y, z], [0, th, 0]));
    }
  }
  if (tacks.length > 0) cumBands.push(mergeAll(tacks));

  // MOLLE: back plate panel + front middle band between admin pouch and mags.
  const molleParts: Geometry[] = [
    at(molleWebbing({ width: pw * 0.86, rows: molleRows, columns: 6, rowSpacing: 0.038 }), [0, topY - 0.025, backOuter - 0.001], [0, Math.PI, 0]),
  ];
  const frontMolleStart = topY - 0.105;
  molleParts.push(at(molleWebbing({ width: pw * 0.86, rows: 2, columns: 6, rowSpacing: 0.036 }), [0, frontMolleStart, frontOuter + 0.0005]));

  // Shoulder straps wrapping over the shoulders.
  const strapParts: Geometry[] = [];
  const padParts: Geometry[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * 0.098;
    const path: Vec3[] = [
      [x, topY - 0.015, frontOuter + 0.004],
      [x + sx * 0.002, topY + 0.032, fz + 0.034],
      [sx * 0.103, topY + 0.066, 0.126],
      [sx * 0.106, topY + 0.09 + lift, 0.032],
      [sx * 0.106, topY + 0.086 + lift, -0.042],
      [sx * 0.102, topY + 0.062, -0.122],
      [x, topY + 0.028, -0.176],
      [x, topY - 0.02, backOuter - 0.004],
    ];
    strapParts.push(strap(path, { width: 0.05, thickness: 0.009, up: [0, 0, 1] }));
    padParts.push(at(rbox(0.06, 0.014, 0.105, 0.006), [sx * 0.106, topY + 0.094 + lift, -0.004], [0.06, 0, 0]));
  }

  // Buckles on the front shoulder strap ends.
  const buckleParts: Geometry[] = [];
  for (const sx of [-1, 1]) {
    buckleParts.push(at(buckle({ width: 0.044, height: 0.03, depth: 0.011 }), [sx * 0.098, topY - 0.072, frontOuter + 0.012]));
    buckleParts.push(at(buckle({ width: 0.044, height: 0.03, depth: 0.011 }), [sx * 0.098, topY - 0.078, backOuter - 0.012], [0, Math.PI, 0]));
  }
  // Cummerbund side adjuster buckles.
  for (const sx of [-1, 1]) {
    buckleParts.push(at(buckle({ width: 0.038, height: 0.026, depth: 0.01 }), [sx * 0.185, cumY0 + 0.062, 0.085], [0, sx * 0.9, 0]));
  }

  // Admin pouch + zipper.
  let adminGeom: Geometry | null = null;
  let zipGeom: Geometry | null = null;
  if (opts.adminPouch !== false) {
    const ay = topY - 0.062;
    const az = frontOuter + 0.012;
    const adminFlap = at(rbox(0.176, 0.03, 0.027, 0.007), [0, ay + 0.023, az + 0.002], [0.08, 0, 0]);
    const adminBody = at(rbox(0.17, 0.072, 0.024, 0.008), [0, ay, az]);
    adminGeom = mergeAll([adminBody, adminFlap]);
    zipGeom = zipper(
      [[-0.07, ay + 0.008, az + 0.0145], [-0.025, ay + 0.01, az + 0.0155], [0.025, ay + 0.01, az + 0.0155], [0.07, ay + 0.008, az + 0.0145]],
      { tapeWidth: 0.018, tapeThickness: 0.0022, toothSpacing: 0.0055, up: [0, 0, 1] },
    );
  }

  // Rear drag handle.
  const handle = strap(
    [[-0.058, topY - 0.01, backOuter - 0.006], [-0.04, topY + 0.028, backOuter - 0.012], [0, topY + 0.036, backOuter - 0.014], [0.04, topY + 0.028, backOuter - 0.012], [0.058, topY - 0.01, backOuter - 0.006]],
    { width: 0.03, thickness: 0.007, up: [0, 0, -1] },
  );

  // Radio pouch + antenna on the left side (+X).
  let radioPouch: Geometry | null = null;
  let radioGeom: Geometry | null = null;
  if (opts.radio !== false) {
    const rx = 0.212, ry = cumY0 + 0.065, rz = 0.045;
    radioPouch = mergeAll([
      at(rbox(0.046, 0.125, 0.076, 0.011), [rx, ry, rz]),
      at(rbox(0.05, 0.03, 0.08, 0.008), [rx, ry + 0.05, rz], [0, 0, -0.05]),
    ]);
    const antenna = at(cylinder({ radius: 0.0048, radiusBottom: 0.006, height: 0.17, segments: 10 }), [rx + 0.003, ry + 0.115, rz - 0.012]);
    const knob = at(cylinder({ radius: 0.0075, height: 0.012, segments: 12 }), [rx + 0.006, ry + 0.062, rz + 0.016]);
    const body = at(rbox(0.034, 0.04, 0.05, 0.006), [rx, ry + 0.022, rz + 0.004]);
    radioGeom = mergeAll([antenna, knob, body]);
  }

  const out: KitPiece[] = [
    piece("vest_front", frontBag, "fabric"),
    piece("vest_back", backBag, "fabric"),
    piece("vest_cummerbund", cummerbund, "fabric"),
    piece("vest_cummerbund_bands", mergeAll(cumBands), "fabric"),
    piece("vest_molle", mergeAll(molleParts), "fabric"),
    piece("vest_straps", mergeAll(strapParts), "fabric"),
    piece("vest_shoulder_pads", mergeAll(padParts), "fabric"),
    piece("vest_buckles", mergeAll(buckleParts), "polymer"),
    piece("vest_handle", handle, "fabric"),
  ];
  if (adminGeom) out.push(piece("vest_admin_pouch", adminGeom, "fabric"));
  if (zipGeom) out.push(piece("vest_zipper", zipGeom, "metal"));
  if (radioPouch) out.push(piece("vest_radio_pouch", radioPouch, "fabric"));
  if (radioGeom) out.push(piece("vest_radio", radioGeom, "polymer"));
  if (mags > 0) {
    const mp = pouchPieces("mag_pouch", { count: mags, width: 0.068, height: 0.135, depth: 0.034, gap: 0.007 });
    const magY = topY - pl + 0.008;
    const magZ = frontOuter + 0.017;
    for (const p of mp) {
      out.push({ name: p.name, geometry: at(p.geometry, [0, magY, magZ]), material: p.material });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Belt
// ---------------------------------------------------------------------------

export interface BeltOptions {
  /** Ellipse radius along X (default 0.172). */
  rx?: number;
  /** Ellipse radius along Z (default 0.13). */
  rz?: number;
  /** Belt height (default 0.055). */
  height?: number;
  /** Belt thickness (default 0.008). */
  thickness?: number;
  /** Include front buckle (default true). */
  buckle?: boolean;
}

/** Web belt ring around the waist. Origin at waist centre, front +Z. */
export function tacticalBelt(opts: BeltOptions = {}): KitPiece[] {
  const rx = assertFinitePositive(opts.rx ?? 0.172, "belt rx");
  const rz = assertFinitePositive(opts.rz ?? 0.13, "belt rz");
  const h = assertFinitePositive(opts.height ?? 0.055, "belt height");
  const th = assertFinitePositive(opts.thickness ?? 0.008, "belt thickness");
  const band = garmentTube({
    profile: [
      { y: -h / 2, rx, rz },
      { y: 0, rx: rx + 0.002, rz: rz + 0.002 },
      { y: h / 2, rx, rz },
    ],
    segments: 48, thickness: th,
  });
  const parts: KitPiece[] = [piece("belt_band", band, "fabric")];
  if (opts.buckle !== false) {
    const buckleGeom = mergeAll([
      at(buckle({ width: 0.058, height: 0.046, depth: 0.013, bevel: 0.003 }), [0, 0, rz + th + 0.004]),
      at(rbox(0.014, 0.062, 0.012, 0.003), [-0.045, 0, rz + th + 0.001]),
      at(rbox(0.014, 0.062, 0.012, 0.003), [0.045, 0, rz + th + 0.001]),
    ]);
    parts.push(piece("belt_buckle", buckleGeom, "polymer"));
  }
  return parts;
}

// ---------------------------------------------------------------------------
// Helmet (SDF shell + rails, mount, straps)
// ---------------------------------------------------------------------------

export interface HelmetOptions {
  /** Shell outer radii (default [0.112, 0.108, 0.135]). */
  radii?: Vec3;
  /** Shell sampling resolution (default 34). */
  resolution?: number;
  /** Chin strap (default true). */
  chinStrap?: boolean;
  /** Rear counterweight pouch (default true). */
  counterweight?: boolean;
}

/**
 * Ballistic helmet around a head. Origin at the head centre (place at the
 * humanoid head landmark), facing +Z. Includes the SDF shell, rim trim, side
 * accessory rails, front NVG shroud, chin strap + cup, and rear counterweight.
 */
export function helmet(opts: HelmetOptions = {}): KitPiece[] {
  const radii = opts.radii ?? [0.112, 0.108, 0.135];
  if (!Array.isArray(radii) || radii.length !== 3 || !radii.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0.03)) {
    throw new Error("gear: helmet radii must be three positive finite numbers");
  }
  const res = opts.resolution ?? 34;
  if (typeof res !== "number" || !Number.isFinite(res) || res < 14 || res > 120) throw new Error("gear: helmet resolution must be between 14 and 120");
  const [rx, ry, rz] = radii;
  const cy = 0.036, cz = -0.006;
  const wall = 0.013;
  const outer = sdEllipsoid([0, cy, cz], [rx, ry, rz]);
  const inner = sdEllipsoid([0, cy, cz], [rx - wall, ry - wall, rz - wall]);
  // Hollow shell: outer minus inner, then cut by the tilted rim plane (higher at the back).
  const shellSdf = sdfSmoothIntersect(
    (x, y, z) => Math.max(outer(x, y, z), -inner(x, y, z)),
    // Keep above rim plane: negative above y = rimY(z).
    (x, y, z) => (0.03 + 0.27 * (z - 0.10)) - y,
    0.008,
  );
  const shell = sdfMesh(shellSdf, {
    min: [-rx - 0.01, -0.06, cz - rz - 0.01],
    max: [rx + 0.01, cy + ry + 0.012, cz + rz + 0.01],
    resolution: res,
  });

  // Rim trim following the tilted cut ellipse.
  const rimPts: Vec3[] = [];
  const rimN = 44;
  for (let i = 0; i < rimN; i++) {
    const t = (i / rimN) * TAU;
    const x = (rx - wall * 0.35) * Math.sin(t);
    const z = cz + (rz - wall * 0.35) * Math.cos(t);
    const y = 0.03 + 0.27 * (z - 0.10);
    rimPts.push([x, y, z]);
  }
  const rim = sweepCurve(rimPts, { radius: 0.006, radialSegments: 7, closed: true, up: [0, 1, 0] });

  // Side accessory rails (ARC-style) on both sides.
  const rails: Geometry[] = [];
  for (const sx of [-1, 1]) {
    rails.push(at(rbox(0.013, 0.024, 0.092, 0.004), [sx * (rx - 0.002), 0.036, 0.004], [0.06, sx * 0.06, 0]));
    for (let i = 0; i < 3; i++) {
      rails.push(at(rbox(0.016, 0.006, 0.011, 0.0015), [sx * (rx + 0.001), 0.044, -0.026 + i * 0.026]));
    }
  }

  // Front NVG shroud + mount.
  const mountY = 0.062, mountZ = cz + rz * Math.sqrt(Math.max(0, 1 - ((mountY - cy) / ry) ** 2)) - 0.002;
  const mount = mergeAll([
    at(rbox(0.048, 0.036, 0.014, 0.005), [0, mountY, mountZ], [-0.24, 0, 0]),
    at(rbox(0.028, 0.02, 0.018, 0.005), [0, mountY - 0.004, mountZ + 0.012], [-0.24, 0, 0]),
    at(cylinder({ radius: 0.006, height: 0.01, segments: 10 }), [0.014, mountY + 0.004, mountZ + 0.012], [Math.PI / 2 - 0.24, 0, 0]),
    at(cylinder({ radius: 0.006, height: 0.01, segments: 10 }), [-0.014, mountY + 0.004, mountZ + 0.012], [Math.PI / 2 - 0.24, 0, 0]),
  ]);

  // Chin strap: two side Y-straps meeting at a chin cup.
  const parts: Geometry[] = [];
  if (opts.chinStrap !== false) {
    for (const sx of [-1, 1]) {
      parts.push(strap([
        [sx * (rx - 0.016), 0.01, 0.04],
        [sx * 0.07, -0.055, 0.058],
        [sx * 0.03, -0.108, 0.072],
        [sx * 0.006, -0.132, 0.074],
      ], { width: 0.018, thickness: 0.004, up: [sx * 0.5, 0, 1] }));
      parts.push(strap([
        [sx * (rx - 0.02), -0.015, -0.03],
        [sx * 0.066, -0.068, -0.005],
        [sx * 0.034, -0.105, 0.045],
        [sx * 0.008, -0.13, 0.068],
      ], { width: 0.015, thickness: 0.004, up: [sx * 0.5, 0, -0.5] }));
    }
    parts.push(at(rbox(0.05, 0.026, 0.03, 0.009), [0, -0.138, 0.076], [0.2, 0, 0]));
  }

  // Rear counterweight / battery pouch.
  const cwY = 0.045, cwZ = cz - rz * Math.sqrt(Math.max(0, 1 - ((cwY - cy) / ry) ** 2)) - 0.008;
  const cw = mergeAll([
    at(rbox(0.078, 0.055, 0.026, 0.01), [0, cwY, cwZ]),
    at(rbox(0.07, 0.012, 0.02, 0.004), [0, cwY + 0.022, cwZ - 0.012], [0.1, 0, 0]),
  ]);

  // Velcro patch seated on the top-front dome surface.
  const patch = at(rbox(0.072, 0.007, 0.04, 0.002), [0, 0.107, 0.093], [-0.73, 0, 0]);

  const out: KitPiece[] = [
    piece("helmet_shell", shell, "polymer"),
    piece("helmet_rim", rim, "polymer"),
    piece("helmet_rails", mergeAll(rails), "polymer"),
    piece("helmet_mount", mount, "polymer"),
  ];
  if (opts.chinStrap !== false) out.push(piece("helmet_chin_strap", mergeAll(parts), "fabric"));
  if (opts.counterweight !== false) out.push(piece("helmet_counterweight", cw, "fabric"));
  out.push(piece("helmet_patch", patch, "fabric"));
  return out;
}

// ---------------------------------------------------------------------------
// Backpack (assault rucksack)
// ---------------------------------------------------------------------------

export interface BackpackOptions {
  /** Pack width (default 0.30). */
  width?: number;
  /** Pack height (default 0.44). */
  height?: number;
  /** Pack depth extending toward -Z (default 0.16). */
  depth?: number;
  /** MOLLE rows on the front pocket (default 3). */
  molleRows?: number;
}

/**
 * Assault backpack. Origin at the centre of the back-attachment face (place
 * on the wearer's back, z = negative); pack extends toward -Z, up +Y.
 */
export function backpack(opts: BackpackOptions = {}): KitPiece[] {
  const w = assertFinitePositive(opts.width ?? 0.30, "backpack width");
  const h = assertFinitePositive(opts.height ?? 0.44, "backpack height");
  const d = assertFinitePositive(opts.depth ?? 0.16, "backpack depth");
  const rows = opts.molleRows ?? 3;
  if (!Number.isInteger(rows) || rows < 1 || rows > 8) throw new Error("gear: backpack molleRows must be an integer between 1 and 8");
  const halfH = h / 2;

  const body = at(rbox(w, h, d, Math.min(0.032, d * 0.22)), [0, 0, -d / 2]);
  // Top lid.
  const lid = at(rbox(w + 0.012, 0.115, d + 0.018, 0.028), [0, halfH - 0.015, -d / 2 - 0.002], [-0.06, 0, 0]);
  // Outer front pocket on the -Z face.
  const pocketH = h * 0.4, pocketD = 0.05;
  const pocketY = -h * 0.13;
  const pocketZ = -d - pocketD / 2 + 0.012;
  const frontPocket = at(rbox(w * 0.72, pocketH, pocketD, 0.022), [0, pocketY, pocketZ]);
  // Side pockets.
  const sideH = h * 0.5, sideD = d * 0.68, sideT = 0.052;
  const sidePockets: Geometry[] = [];
  for (const sx of [-1, 1]) {
    sidePockets.push(at(rbox(sideT, sideH, sideD, 0.02), [sx * (w / 2 + sideT / 2 - 0.008), -h * 0.08, -d / 2]));
  }
  const sideGeom = mergeAll(sidePockets);

  // MOLLE webbing on the front pocket face (rotated to face -Z).
  const molle = at(
    molleWebbing({ width: w * 0.56, rows, columns: 6, rowSpacing: 0.036 }),
    [0, pocketY + pocketH * 0.22, pocketZ - pocketD / 2 - 0.0005],
    [0, Math.PI, 0],
  );

  // Straps: two lid compression straps + two side compression straps.
  const strapGeoms: Geometry[] = [];
  const buckleGeoms: Geometry[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * w * 0.27;
    // Lid strap from top of lid down the front to the pocket.
    const lidPath: Vec3[] = [
      [x, halfH + 0.036, -d * 0.38],
      [x, halfH + 0.04, -d * 0.62],
      [x, halfH + 0.022, -d - 0.022],
      [x, halfH - 0.045, -d - 0.026],
      [x, halfH - 0.11, -d - 0.02],
    ];
    strapGeoms.push(strap(lidPath, { width: 0.022, thickness: 0.005, up: [0, 0.3, -1] }));
    buckleGeoms.push(at(buckle({ width: 0.034, height: 0.026, depth: 0.01 }), [x, halfH - 0.095, -d - 0.03], [0.1, Math.PI, 0]));
    // Side compression straps over the side pockets.
    for (let s = 0; s < 2; s++) {
      const y = halfH - 0.13 - s * 0.12;
      const sidePath: Vec3[] = [
        [sx * (w / 2 - 0.01), y, -d * 0.22],
        [sx * (w / 2 + sideT * 0.5), y, -d * 0.42],
        [sx * (w / 2 + sideT - 0.004), y, -d * 0.64],
        [sx * (w / 2 + sideT * 0.5), y, -d * 0.85],
        [sx * (w / 2 - 0.01), y, -d * 0.98],
      ];
      strapGeoms.push(strap(sidePath, { width: 0.02, thickness: 0.0045, up: [sx, 0, -0.2] }));
      buckleGeoms.push(at(
        buckle({ width: 0.03, height: 0.024, depth: 0.009 }),
        [sx * (w / 2 + sideT + 0.001), y, -d * 0.62],
        [0, sx * Math.PI / 2, 0],
      ));
    }
  }
  // Top grab handle.
  strapGeoms.push(strap([
    [-0.062, halfH + 0.038, -d * 0.45],
    [-0.045, halfH + 0.075, -d * 0.45],
    [0, halfH + 0.086, -d * 0.45],
    [0.045, halfH + 0.075, -d * 0.45],
    [0.062, halfH + 0.038, -d * 0.45],
  ], { width: 0.028, thickness: 0.006, up: [0, 1, 0] }));

  // Zippers: pocket arch and side pocket tops (sliders on both).
  const zipGeoms: Geometry[] = [];
  const pFace = pocketZ - pocketD / 2;
  zipGeoms.push(zipper([
    [-w * 0.31, pocketY + pocketH * 0.3, pFace + 0.004],
    [-w * 0.18, pocketY + pocketH * 0.4, pFace + 0.0005],
    [0, pocketY + pocketH * 0.43, pFace - 0.003],
    [w * 0.18, pocketY + pocketH * 0.4, pFace + 0.0005],
    [w * 0.31, pocketY + pocketH * 0.3, pFace + 0.004],
  ], { tapeWidth: 0.019, tapeThickness: 0.0022, toothSpacing: 0.0055, up: [0, 0.2, -1] }));
  const sideTopY = -h * 0.08 + sideH / 2 + 0.001;
  for (const sx of [-1, 1]) {
    const xs = sx * (w / 2 + sideT * 0.45);
    zipGeoms.push(zipper([
      [xs, sideTopY, -d * 0.18],
      [xs, sideTopY, -d * 0.5],
      [xs, sideTopY, -d * 0.82],
    ], { tapeWidth: 0.017, tapeThickness: 0.002, toothSpacing: 0.005, up: [0, 1, 0] }));
  }

  return [
    piece("pack_body", body, "fabric"),
    piece("pack_lid", lid, "fabric"),
    piece("pack_front_pocket", frontPocket, "fabric"),
    piece("pack_side_pockets", sideGeom, "fabric"),
    piece("pack_molle", molle, "fabric"),
    piece("pack_straps", mergeAll(strapGeoms), "fabric"),
    piece("pack_buckles", mergeAll(buckleGeoms), "polymer"),
    piece("pack_zippers", mergeAll(zipGeoms), "metal"),
  ];
}

// ---------------------------------------------------------------------------
// Rifle (carbine with stock, mag, handguard, rail, optic, suppressor)
// ---------------------------------------------------------------------------

export interface RifleOptions {
  /** Optic type (default "holo"): red-dot frame, scope tube, or iron sights only. */
  optic?: "holo" | "scope" | "iron";
  /** Muzzle suppressor instead of a brake (default true). */
  suppressor?: boolean;
  /** Folded backup iron sights (default true). */
  backupSights?: boolean;
}

/**
 * Tactical carbine. Origin at the receiver centre above the pistol grip;
 * barrel points +Z, up +Y, ejection port on +X (right). Overall length ~0.85 m.
 */
export function rifle(opts: RifleOptions = {}): KitPiece[] {
  const optic = opts.optic ?? "holo";
  if (optic !== "holo" && optic !== "scope" && optic !== "iron") {
    throw new Error('gear: rifle optic must be "holo", "scope" or "iron"');
  }
  const suppressor = opts.suppressor !== false;
  const backup = opts.backupSights !== false;

  // Receiver group (upper + lower + magwell).
  const receiver = mergeAll([
    at(rbox(0.05, 0.082, 0.24, 0.009), [0, 0, 0.035]),
    at(rbox(0.046, 0.066, 0.075, 0.008), [0, -0.038, 0.082], [0.2, 0, 0]),
    at(rbox(0.044, 0.03, 0.075, 0.007), [0, 0.044, 0.035]),
  ]);
  // Top Picatinny rail (base + teeth) + short bottom handguard rail.
  const railParts: Geometry[] = [
    at(rbox(0.022, 0.012, 0.52, 0.002), [0, 0.063, 0.125]),
  ];
  for (let z = -0.11; z <= 0.36; z += 0.016) {
    railParts.push(at(rbox(0.022, 0.006, 0.008, 0.0012), [0, 0.071, z]));
  }
  for (let z = 0.2; z <= 0.34; z += 0.018) {
    railParts.push(at(rbox(0.018, 0.006, 0.009, 0.001), [0, -0.022, z]));
  }

  // Handguard with M-LOK style slots.
  const hg = at(rbox(0.05, 0.054, 0.245, 0.012), [0, 0.02, 0.275]);
  const hgSlots: Geometry[] = [];
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      hgSlots.push(at(rbox(0.004, 0.014, 0.03, 0.0015), [sx * 0.0255, 0.02, 0.19 + i * 0.043]));
    }
  }
  for (let i = 0; i < 4; i++) {
    hgSlots.push(at(rbox(0.016, 0.004, 0.028, 0.0015), [0, -0.008, 0.2 + i * 0.043]));
  }

  // Barrel, gas block, gas tube, muzzle device / suppressor.
  const barrelParts: Geometry[] = [
    at(cylinder({ radius: 0.0105, height: 0.18, segments: 14 }), [0, 0.02, 0.455], [Math.PI / 2, 0, 0]),
    at(rbox(0.027, 0.034, 0.03, 0.004), [0, 0.03, 0.395]),
    at(cylinder({ radius: 0.0045, height: 0.15, segments: 8 }), [0, 0.049, 0.33], [Math.PI / 2, 0, 0]),
  ];
  if (suppressor) {
    barrelParts.push(at(cylinder({ radius: 0.021, height: 0.15, segments: 20 }), [0, 0.02, 0.585], [Math.PI / 2, 0, 0]));
    barrelParts.push(at(cylinder({ radius: 0.023, height: 0.012, segments: 20 }), [0, 0.02, 0.514], [Math.PI / 2, 0, 0]));
    barrelParts.push(at(cylinder({ radius: 0.022, height: 0.008, segments: 20 }), [0, 0.02, 0.658], [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 3; i++) {
      barrelParts.push(at(torus({ radius: 0.0212, tube: 0.0018, radialSegments: 6, tubularSegments: 20 }), [0, 0.02, 0.55 + i * 0.035], [Math.PI / 2, 0, 0]));
    }
  } else {
    barrelParts.push(at(cylinder({ radius: 0.016, height: 0.052, segments: 14 }), [0, 0.02, 0.555], [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 2; i++) {
      barrelParts.push(at(rbox(0.036, 0.018, 0.008, 0.003), [0, 0.02, 0.545 + i * 0.02]));
    }
  }

  // Stock: buffer tube + buttstock body + cheek rest + buttpad + sling slot.
  const stock = mergeAll([
    at(cylinder({ radius: 0.0145, height: 0.17, segments: 12 }), [0, 0.03, -0.145], [Math.PI / 2, 0, 0]),
    at(rbox(0.042, 0.105, 0.15, 0.012), [0, -0.005, -0.19], [0.03, 0, 0]),
    at(rbox(0.038, 0.032, 0.105, 0.01), [0, 0.046, -0.195], [0.02, 0, 0]),
    at(rbox(0.046, 0.122, 0.02, 0.007), [0, -0.008, -0.266], [0.03, 0, 0]),
    at(rbox(0.024, 0.035, 0.076, 0.008), [0, -0.055, -0.175], [0.03, 0, 0]),
    at(rbox(0.048, 0.022, 0.034, 0.004), [0, 0.014, -0.24]),
  ]);

  // Pistol grip + trigger guard + trigger + controls.
  const grip = mergeAll([
    at(rbox(0.032, 0.1, 0.046, 0.011), [0, -0.086, -0.012], [0.33, 0, 0]),
    at(rbox(0.036, 0.016, 0.054, 0.005), [0, -0.136, -0.028], [0.33, 0, 0]),
  ]);
  const details = mergeAll([
    // Trigger guard loop.
    at(rbox(0.008, 0.036, 0.006, 0.0015), [0, -0.042, 0.036]),
    at(rbox(0.008, 0.006, 0.058, 0.0015), [0, -0.06, 0.008]),
    at(rbox(0.007, 0.024, 0.007, 0.0015), [0, -0.044, 0.019], [-0.3, 0, 0]),
    // Charging handle + ejection port + forward assist + mag release.
    at(rbox(0.05, 0.012, 0.016, 0.003), [0, 0.042, -0.085]),
    at(rbox(0.004, 0.02, 0.058, 0.0015), [0.026, 0.02, 0.048]),
    at(cylinder({ radius: 0.008, height: 0.028, segments: 10 }), [0.028, 0.032, 0.012], [0, 0, Math.PI / 2]),
    at(cylinder({ radius: 0.009, height: 0.016, segments: 10 }), [-0.028, -0.006, 0.07], [0, 0, Math.PI / 2]),
    // Sling swivel points.
    at(torus({ radius: 0.01, tube: 0.0028, radialSegments: 6, tubularSegments: 14 }), [-0.024, -0.008, -0.245], [0, Math.PI / 2, 0]),
    at(torus({ radius: 0.01, tube: 0.0028, radialSegments: 6, tubularSegments: 14 }), [0.026, 0.006, 0.32], [0, Math.PI / 2, 0]),
  ]);

  // Curved magazine: 5 overlapping tilted rounded boxes forming a gentle forward curve.
  const magParts: Geometry[] = [];
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const y = -0.062 - t * 0.15;
    const z = 0.09 + 0.045 * t * t;
    const ang = 0.2 + t * 0.34;
    magParts.push(at(rbox(0.03, 0.045, 0.064, 0.007), [0, y, z], [ang, 0, 0]));
  }
  magParts.push(at(rbox(0.036, 0.014, 0.072, 0.004), [0, -0.222, 0.143], [0.54, 0, 0]));
  const magazine = mergeAll(magParts);

  // Optic: holo/red-dot sight or scope tube.
  const opticParts: Geometry[] = [];
  if (optic === "holo") {
    const oy = 0.09, oz = 0.055;
    opticParts.push(at(rbox(0.046, 0.016, 0.08, 0.004), [0, oy - 0.008, oz])); // base clamp
    opticParts.push(at(rbox(0.048, 0.022, 0.07, 0.005), [0, oy + 0.006, oz])); // body
    // Hood frame around the window.
    const hoodY = oy + 0.042, hoodZ = oz - 0.004;
    opticParts.push(at(rbox(0.05, 0.007, 0.036, 0.002), [0, hoodY + 0.026, hoodZ]));
    opticParts.push(at(rbox(0.05, 0.006, 0.036, 0.002), [0, hoodY - 0.026, hoodZ]));
    opticParts.push(at(rbox(0.008, 0.056, 0.036, 0.002), [-0.021, hoodY, hoodZ]));
    opticParts.push(at(rbox(0.008, 0.056, 0.036, 0.002), [0.021, hoodY, hoodZ]));
    opticParts.push(at(cylinder({ radius: 0.007, height: 0.014, segments: 10 }), [0.03, oy - 0.002, oz + 0.01], [0, 0, Math.PI / 2]));
    opticParts.push(at(cylinder({ radius: 0.007, height: 0.014, segments: 10 }), [-0.03, oy - 0.002, oz + 0.01], [0, 0, Math.PI / 2]));
  } else if (optic === "scope") {
    const oy = 0.108, oz = 0.06;
    opticParts.push(at(cylinder({ radius: 0.019, height: 0.22, segments: 18 }), [0, oy, oz], [Math.PI / 2, 0, 0]));
    opticParts.push(at(cylinder({ radius: 0.028, radiusTop: 0.022, height: 0.06, segments: 18 }), [0, oy, oz + 0.135], [Math.PI / 2, 0, 0]));
    opticParts.push(at(cylinder({ radius: 0.017, height: 0.04, segments: 18 }), [0, oy, oz - 0.12], [Math.PI / 2, 0, 0]));
    // Rings + turret.
    for (const rz of [-0.045, 0.045]) {
      opticParts.push(at(rbox(0.04, 0.058, 0.018, 0.004), [0, oy - 0.006, oz + rz]));
      opticParts.push(at(rbox(0.03, 0.024, 0.03, 0.004), [0, oy - 0.046, oz + rz]));
    }
    opticParts.push(at(cylinder({ radius: 0.009, height: 0.02, segments: 12 }), [0, oy + 0.022, oz + 0.01], [0, 0, 0]));
    opticParts.push(at(cylinder({ radius: 0.009, height: 0.02, segments: 12 }), [0.024, oy, oz + 0.01], [0, 0, Math.PI / 2]));
  }
  // Folded backup iron sights.
  if (backup) {
    opticParts.push(at(rbox(0.024, 0.016, 0.03, 0.003), [0, 0.078, -0.055]));
    opticParts.push(at(rbox(0.024, 0.015, 0.028, 0.003), [0, 0.078, 0.355]));
    opticParts.push(at(rbox(0.006, 0.022, 0.008, 0.002), [0, 0.088, 0.355]));
  }

  const out: KitPiece[] = [
    piece("rifle_receiver", receiver, "gunmetal"),
    piece("rifle_rail", mergeAll(railParts), "gunmetal"),
    piece("rifle_handguard", hg, "polymer"),
    piece("rifle_handguard_slots", mergeAll(hgSlots), "dark"),
    piece("rifle_barrel", mergeAll(barrelParts), "steel"),
    piece("rifle_stock", stock, "polymer"),
    piece("rifle_grip", grip, "polymer"),
    piece("rifle_mag", magazine, "polymer"),
    piece("rifle_details", details, "gunmetal"),
  ];
  if (opticParts.length > 0) out.push(piece("rifle_optic", mergeAll(opticParts), "polymer"));
  if (optic === "holo") {
    // Glass window inside the hood frame.
    out.push(piece("rifle_optic_lens", at(rbox(0.036, 0.04, 0.004, 0.001), [0, 0.132, 0.051]), "glass"));
  } else if (optic === "scope") {
    // Objective and ocular glass discs.
    out.push(piece("rifle_optic_lens", mergeAll([
      at(cylinder({ radius: 0.024, height: 0.003, segments: 18 }), [0, 0.108, 0.168], [Math.PI / 2, 0, 0]),
      at(cylinder({ radius: 0.015, height: 0.003, segments: 18 }), [0, 0.108, -0.143], [Math.PI / 2, 0, 0]),
    ]), "glass"));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Knee pads
// ---------------------------------------------------------------------------

export interface KneePadOptions {
  /** Pad cap radii (default [0.08, 0.095, 0.055]). */
  radii?: Vec3;
  /** SDF resolution (default 24). */
  resolution?: number;
}

/**
 * Hard-shell knee pad with wrap straps and rivets. Origin at the front centre
 * of the kneecap, pad faces +Z; straps wrap around the leg behind (-Z).
 */
export function kneePad(opts: KneePadOptions = {}): KitPiece[] {
  const radii = opts.radii ?? [0.08, 0.095, 0.055];
  if (!Array.isArray(radii) || radii.length !== 3 || !radii.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0.02)) {
    throw new Error("gear: kneePad radii must be three positive finite numbers");
  }
  const res = opts.resolution ?? 24;
  if (!Number.isFinite(res) || res < 10 || res > 80) throw new Error("gear: kneePad resolution must be between 10 and 80");
  const [rx, ry, rz] = radii;
  // Rounded shield cap: rounded box clipped flat at the back (z >= 0), face at z = 0.02.
  const faceZ = 0.02;
  const halfZ = 0.038;
  const shield = sdBox([0, 0, faceZ - halfZ], [rx * 0.92, ry * 0.95, halfZ], { round: Math.min(rx, ry) * 0.42 });
  const padSdf = sdfSmoothIntersect(shield, (x, y, z) => -z, 0.008);
  const capSdf = sdfMesh(padSdf, {
    min: [-rx - 0.01, -ry - 0.01, -0.006],
    max: [rx + 0.01, ry + 0.01, faceZ + 0.012],
    resolution: res,
  });
  // Raised longitudinal ribs on the shield face.
  const ribs: Geometry[] = [];
  for (const sx of [-1, 1]) {
    ribs.push(at(rbox(0.013, ry * 1.18, 0.01, 0.0035), [sx * rx * 0.24, 0, faceZ - 0.001]));
  }
  const cap = mergeAll([capSdf, ...ribs]);
  // Rivets on the pad face.
  const rivets: Geometry[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    rivets.push(at(sphere({ radius: 0.006, widthSegments: 8, heightSegments: 6 }), [sx * rx * 0.44, sy * ry * 0.58, faceZ + 0.001]));
  }
  // Wrap straps (wide cloth band, open at the front pad).
  const straps = garmentTube({
    profile: [
      { y: -0.027, rx: rx * 1.04, rz: rz * 1.34, cz: -0.078 },
      { y: 0, rx: rx * 1.06, rz: rz * 1.37, cz: -0.078 },
      { y: 0.027, rx: rx * 1.04, rz: rz * 1.34, cz: -0.078 },
    ],
    segments: 26,
    arcStart: 0.62,
    arcLength: TAU - 1.24,
    thickness: 0.0045,
  });
  // Side buckle on the strap.
  const hardware = mergeAll([
    at(buckle({ width: 0.034, height: 0.028, depth: 0.01 }), [rx * 0.95, 0, -0.02], [0, Math.PI / 2, 0]),
    at(rbox(0.018, 0.036, 0.005, 0.0015), [-rx * 0.98, 0.005, -0.03], [0, Math.PI / 2, 0]),
  ]);
  return [
    piece("kneepad_cap", cap, "polymer"),
    piece("kneepad_straps", straps, "fabric"),
    piece("kneepad_rivets", mergeAll(rivets), "steel"),
    piece("kneepad_hardware", hardware, "polymer"),
  ];
}

// ---------------------------------------------------------------------------
// Combat boots (SDF uppers + rubber soles + laces)
// ---------------------------------------------------------------------------

export interface BootOptions {
  /** Horizontal distance between the ankles (default 0.20). */
  spacing?: number;
  /** Boot shaft height (default 0.245). */
  shaftHeight?: number;
  /** Upper SDF resolution (default 30). */
  resolution?: number;
}

/**
 * Build the right boot (ankle-local space: x = 0 at the ankle centre, y = 0 on
 * the ground, toes +Z) as named kit pieces.
 */
function buildBootParts(shaft: number, res: number): KitPiece[] {
  // Right boot in ankle-local space (x = 0 at the ankle centre).
  let up: Sdf = sdEllipsoid([0, 0.07, 0.065], [0.05, 0.052, 0.115]); // vamp
  up = sdfSmoothUnion(up, sdSphere([0, 0.058, 0.15], 0.05), 0.03); // toe box
  up = sdfSmoothUnion(up, sdEllipsoid([0, 0.078, -0.038], [0.046, 0.072, 0.052]), 0.03); // heel counter
  up = sdfSmoothUnion(up, sdCapsule([0, 0.1, -0.005], [0, shaft - 0.012, -0.012], 0.05, 0.055), 0.035); // shaft
  up = sdfSmoothUnion(up, sdCapsule([0, 0.115, 0.045], [0, shaft - 0.012, 0.03], 0.038, 0.042), 0.03); // tongue
  up = sdfSmoothUnion(up, sdEllipsoid([0, 0.125, 0.055], [0.046, 0.035, 0.052]), 0.025); // eyestay / instep
  up = sdfSmoothUnion(up, sdEllipsoid([0, shaft - 0.008, -0.01], [0.058, 0.03, 0.066]), 0.028); // padded collar
  // Cut flat bottom at the midsole line and flat top at the shaft.
  up = sdfSmoothIntersect(up, (x, y, z) => 0.03 - y, 0.008);
  up = sdfSmoothIntersect(up, (x, y, z) => y - shaft, 0.008);
  const upperR = sdfMesh(up, {
    min: [-0.07, 0.015, -0.105],
    max: [0.07, shaft + 0.012, 0.22],
    resolution: res,
  });
  const toeR = at(rbox(0.1, 0.042, 0.06, 0.018), [0, 0.052, 0.172]);
  const soleR = at(rbox(0.104, 0.026, 0.3, 0.009), [0, 0.013, 0.05]);
  const midR = mergeAll([
    at(rbox(0.108, 0.016, 0.305, 0.005), [0, 0.032, 0.05]),
    at(rbox(0.098, 0.028, 0.03, 0.006), [0, 0.024, 0.2]),
  ]);
  // Tread lugs under the sole.
  const lugs: Geometry[] = [];
  for (let i = 0; i < 7; i++) {
    lugs.push(at(rbox(i % 2 === 0 ? 0.092 : 0.072, 0.008, 0.024, 0.002), [0, 0.002, -0.07 + i * 0.04]));
  }
  // Laces across the instep/tongue, wrapping back toward the eyestay edges.
  const laces: Geometry[] = [];
  const rows: Array<[number, number, number]> = [
    [0.128, 0.116, 0.035], [0.15, 0.098, 0.0355], [0.172, 0.084, 0.036], [0.194, 0.078, 0.036], [0.216, 0.08, 0.0355],
  ];
  for (const [y, z, w] of rows) {
    laces.push(sweepCurve([
      [-w, y - 0.005, z - 0.018], [-w * 0.45, y, z - 0.004], [0, y + 0.002, z], [w * 0.45, y, z - 0.004], [w, y - 0.005, z - 0.018],
    ], { radius: 0.0026, radialSegments: 5, caps: true }));
    laces.push(sweepCurve([
      [-w * 0.82, y + 0.007, z - 0.016], [0, y + 0.009, z + 0.003], [w * 0.82, y + 0.007, z - 0.016],
    ], { radius: 0.0022, radialSegments: 5, caps: true }));
  }
  // Tongue pull loop at the top of the lacing.
  laces.push(sweepCurve([
    [0, 0.224, 0.076], [0, 0.252, 0.092], [0, 0.268, 0.078], [0, 0.248, 0.06],
  ], { radius: 0.003, radialSegments: 5, caps: true }));

  return [
    piece("boot_upper", upperR, "leather"),
    piece("boot_toe_cap", toeR, "rubber"),
    piece("boot_sole", mergeAll([soleR, ...lugs]), "rubber"),
    piece("boot_midsole", midR, "rubber"),
    piece("boot_laces", mergeAll(laces), "leather"),
  ];
}

export interface SingleBootOptions {
  /** Boot shaft height (default 0.245). */
  shaftHeight?: number;
  /** Upper SDF resolution (default 30). */
  resolution?: number;
}

/**
 * One lace-up combat boot (right, ankle-local: x = 0 at the ankle centre,
 * y = 0 on the ground, toes +Z). The boot is mirror-symmetric in x, so the
 * same pieces fit the left foot. Use with a posed foot frame.
 */
export function singleBoot(opts: SingleBootOptions = {}): KitPiece[] {
  const shaft = assertFinitePositive(opts.shaftHeight ?? 0.245, "singleBoot shaftHeight");
  if (shaft < 0.14 || shaft > 0.5) throw new Error("gear: singleBoot shaftHeight must be between 0.14 and 0.5");
  const res = opts.resolution ?? 30;
  if (!Number.isFinite(res) || res < 12 || res > 100) throw new Error("gear: singleBoot resolution must be between 12 and 100");
  return buildBootParts(shaft, res);
}

/**
 * Pair of lace-up combat boots. Origin on the ground between both ankles
 * (matches the humanoid ankles at x = ±0.10), toes +Z.
 */
export function boots(opts: BootOptions = {}): KitPiece[] {
  const spacing = assertFinitePositive(opts.spacing ?? 0.20, "boots spacing");
  const shaft = assertFinitePositive(opts.shaftHeight ?? 0.245, "boots shaftHeight");
  if (shaft < 0.14 || shaft > 0.5) throw new Error("gear: boots shaftHeight must be between 0.14 and 0.5");
  const res = opts.resolution ?? 30;
  if (!Number.isFinite(res) || res < 12 || res > 100) throw new Error("gear: boots resolution must be between 12 and 100");
  const names = ["boot_uppers", "boot_toe_caps", "boot_soles", "boot_midsoles", "boot_laces"];
  return buildBootParts(shaft, res).map((p, i) => piece(names[i], mirrorGeometry(at(p.geometry, [spacing / 2, 0, 0]), "x"), p.material));
}
