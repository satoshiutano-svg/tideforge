// Software preview renderer: z-buffered triangle rasterizer with per-pixel
// Blinn-Phong + hemisphere lighting, ACES tone mapping, supersampling,
// analytic studio ground with blurred planar cast shadow, and a labelled
// six-view turnaround sheet. Zero GPU, zero native dependencies.

import { deflateSync } from "node:zlib";
import { type Rgb, type Bounds, type CompiledAsset, type ResolvedMaterial, type TextureKind, DEG, type Vec3, applyNormalMatrix, cross, normalize, parseColor, texturePattern, transformPoint } from "./core.ts";

export interface RenderedImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

interface RenderPart {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  material: number;
}

interface RenderMaterial {
  doubleSided: boolean;
  r: number;
  g: number;
  b: number;
  sr: number;
  sg: number;
  sb: number;
  metal: number;
  rough: number;
  f0r: number;
  f0g: number;
  f0b: number;
  power: number;
  specNorm: number;
  er: number;
  eg: number;
  eb: number;
  tex: TextureKind | null;
  /** Precomputed x^power * specNorm table (1024 steps) for cheap specular. */
  specLut: Float32Array;
}

const SPEC_LUT_N = 1024;

function makeSpecLut(power: number, specNorm: number): Float32Array {
  const lut = new Float32Array(SPEC_LUT_N);
  for (let i = 1; i < SPEC_LUT_N; i++) {
    lut[i] = Math.pow(i / (SPEC_LUT_N - 1), power) * specNorm;
  }
  return lut;
}

function sampleSpecLut(lut: Float32Array, ndh: number): number {
  if (ndh <= 0) return 0;
  const x = ndh >= 1 ? SPEC_LUT_N - 1.001 : ndh * (SPEC_LUT_N - 1);
  const i = x | 0;
  return lut[i] + (lut[i + 1] - lut[i]) * (x - i);
}

const CLAY_SPEC_LUT = makeSpecLut(20, 1.75);

export interface PreparedScene {
  asset: CompiledAsset;
  parts: RenderPart[];
  materials: RenderMaterial[];
  bounds: Bounds;
  background: Rgb;
}

export type RenderMode = "beauty" | "wireframe" | "normals" | "albedo" | "uv" | "clay";

export interface ViewOptions {
  width: number;
  height: number;
  azimuth?: number;
  elevation?: number;
  fov?: number;
  fill?: number;
  ssaa?: number;
  ground?: boolean;
  shadow?: boolean;
  background?: string;
  /** Shading mode: beauty (default) or diagnostic (wireframe/normals/albedo/uv/clay). */
  mode?: RenderMode;
  /** Output alpha 0 where no geometry is hit (for ASCII / cutouts). */
  transparent?: boolean;
  /** Wireframe line width in render pixels (scaled with ssaa when omitted). */
  lineWidth?: number;
  /** Screen-space ambient occlusion for beauty/clay renders (default true). */
  ssao?: boolean;
}

function prepareMaterial(m: ResolvedMaterial): RenderMaterial {
  const power = Math.min(256, Math.max(2, 2 / Math.pow(m.roughness, 4) - 2));
  const [r, g, b] = m.linear;
  const [sr, sg, sb] = parseColor(m.colorHex);
  const e = m.emissiveLinear;
  return {
    doubleSided: m.doubleSided,
    r,
    g,
    b,
    sr,
    sg,
    sb,
    metal: m.metallic,
    rough: m.roughness,
    f0r: 0.04 + (r - 0.04) * m.metallic,
    f0g: 0.04 + (g - 0.04) * m.metallic,
    f0b: 0.04 + (b - 0.04) * m.metallic,
    power,
    specNorm: Math.min(10, Math.max(0.6, (power + 8) / 16)),
    er: e ? e[0] * m.emissiveStrength : 0,
    eg: e ? e[1] * m.emissiveStrength : 0,
    eb: e ? e[2] * m.emissiveStrength : 0,
    tex: m.texture,
    specLut: makeSpecLut(power, Math.min(10, Math.max(0.6, (power + 8) / 16))),
  };
}

// Tileable 256×256 procedural texture lookup tables, sampled with bilinear
// filtering in the rasterizer. Built lazily once per texture kind.
const TEX_LUT_SIZE = 256;
const TEX_LUT_MASK = TEX_LUT_SIZE - 1;
const texLutCache = new Map<TextureKind, Float32Array>();

function getTextureLut(kind: TextureKind): Float32Array {
  let lut = texLutCache.get(kind);
  if (!lut) {
    lut = new Float32Array(TEX_LUT_SIZE * TEX_LUT_SIZE);
    const inv = 1 / TEX_LUT_SIZE;
    for (let y = 0; y < TEX_LUT_SIZE; y++) {
      for (let x = 0; x < TEX_LUT_SIZE; x++) {
        lut[y * TEX_LUT_SIZE + x] = texturePattern(kind, (x + 0.5) * inv, (y + 0.5) * inv);
      }
    }
    texLutCache.set(kind, lut);
  }
  return lut;
}

export function prepareScene(asset: CompiledAsset): PreparedScene {
  const parts: RenderPart[] = asset.parts.map((p) => {
    const src = p.geometry;
    const vCount = src.positions.length / 3;
    const positions = new Float32Array(src.positions.length);
    const normals = new Float32Array(src.positions.length);
    for (let i = 0; i < vCount; i++) {
      const wp = transformPoint(p.worldMatrix, [src.positions[i * 3], src.positions[i * 3 + 1], src.positions[i * 3 + 2]]);
      positions[i * 3] = wp[0];
      positions[i * 3 + 1] = wp[1];
      positions[i * 3 + 2] = wp[2];
      const wn = applyNormalMatrix(p.normalMatrix, [src.normals[i * 3], src.normals[i * 3 + 1], src.normals[i * 3 + 2]]);
      normals[i * 3] = wn[0];
      normals[i * 3 + 1] = wn[1];
      normals[i * 3 + 2] = wn[2];
    }
    return { positions, normals, indices: src.indices, material: p.material };
  });
  return {
    asset,
    parts,
    materials: asset.materials.map(prepareMaterial),
    bounds: asset.bounds,
    background: parseColor(asset.background, "background"),
  };
}

// ---------------------------------------------------------------------------
// Tone mapping (ACES filmic -> sRGB) as a LUT
// ---------------------------------------------------------------------------

const TL_SCALE = 2048;
const TL_MAX = 8;
const TL_LUT = new Float32Array(TL_SCALE * TL_MAX + 2);
for (let i = 0; i < TL_LUT.length; i++) {
  const x = i / TL_SCALE;
  const a = x * (2.51 * x + 0.03);
  const b = x * (2.43 * x + 0.59) + 0.14;
  let c = a / b;
  if (c < 0) c = 0;
  if (c > 1) c = 1;
  TL_LUT[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function toneSrgb(x: number): number {
  if (x <= 0) return 0;
  const f = x * TL_SCALE;
  if (f >= TL_MAX * TL_SCALE) return 1;
  const i = f | 0;
  return TL_LUT[i] + (TL_LUT[i + 1] - TL_LUT[i]) * (f - i);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

interface Camera {
  eye: Vec3;
  center: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  tanHalf: number;
  aspect: number;
}

function makeCamera(
  bounds: Bounds,
  fitPoints: Float32Array[],
  azDeg: number,
  elDeg: number,
  fovDeg: number,
  aspect: number,
  fill: number,
): Camera {
  const center = bounds.center;
  const az = azDeg * DEG;
  const el = Math.max(-89, Math.min(89, elDeg)) * DEG;
  const dir: Vec3 = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
  const forward: Vec3 = [-dir[0], -dir[1], -dir[2]];
  const rawRight = cross(forward, [0, 1, 0]);
  const right = Math.hypot(rawRight[0], rawRight[1], rawRight[2]) < 1e-6 ? ([1, 0, 0] as Vec3) : normalize(rawRight);
  const up = normalize(cross(right, forward));
  const tanHalf = Math.tan((fovDeg * DEG) / 2);
  const fillX = tanHalf * aspect * fill;
  const fillY = tanHalf * fill;

  // Fit every world-space vertex inside `fill` of the frame (tighter than AABB corners).
  let dist = 1e-3;
  let maxSpan = Math.max(bounds.size[0], bounds.size[1], bounds.size[2]);
  for (const P of fitPoints) {
    for (let i = 0; i < P.length; i += 3) {
      const rx = P[i] - center[0], ry = P[i + 1] - center[1], rz = P[i + 2] - center[2];
      const xr = rx * right[0] + ry * right[1] + rz * right[2];
      const yu = rx * up[0] + ry * up[1] + rz * up[2];
      const zf = rx * forward[0] + ry * forward[1] + rz * forward[2];
      const needX = Math.abs(xr) / fillX - zf;
      const needY = Math.abs(yu) / fillY - zf;
      if (needX > dist) dist = needX;
      if (needY > dist) dist = needY;
    }
  }
  const minDist = Math.max(maxSpan * 0.08 + 0.01, 1e-3);
  if (dist < minDist) dist = minDist;
  const eye: Vec3 = [center[0] + dir[0] * dist, center[1] + dir[1] * dist, center[2] + dir[2] * dist];
  return { eye, center, forward, right, up, tanHalf, aspect };
}

// ---------------------------------------------------------------------------
// Planar cast shadow
// ---------------------------------------------------------------------------

function boxBlurH(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number): void {
  const inv = 1 / (radius * 2 + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const xi = i < 0 ? 0 : i >= w ? w - 1 : i;
      sum += src[row + xi];
    }
    for (let x = 0; x < w; x++) {
      dst[row + x] = sum * inv;
      let addX = x + radius + 1;
      if (addX >= w) addX = w - 1;
      let subX = x - radius;
      if (subX < 0) subX = 0;
      sum += src[row + addX] - src[row + subX];
    }
  }
}

function boxBlurV(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number): void {
  const inv = 1 / (radius * 2 + 1);
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const yi = i < 0 ? 0 : i >= h ? h - 1 : i;
      sum += src[yi * w + x];
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum * inv;
      let addY = y + radius + 1;
      if (addY >= h) addY = h - 1;
      let subY = y - radius;
      if (subY < 0) subY = 0;
      sum += src[addY * w + x] - src[subY * w + x];
    }
  }
}

function buildShadowBuffer(
  prepared: PreparedScene,
  camera: Camera,
  w: number,
  h: number,
  lightDir: Vec3,
  groundY: number,
): Float32Array {
  const buf = new Float32Array(w * h);
  const [ex, ey, ez] = camera.eye;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const [fx, fy, fz] = camera.forward;
  const projX = w * 0.5 / (camera.tanHalf * camera.aspect);
  const projY = h * 0.5 / camera.tanHalf;
  const lx = lightDir[0], ly = lightDir[1], lz = lightDir[2];
  if (ly < 1e-3) return buf;
  const hw = w * 0.5, hh = h * 0.5;

  for (const part of prepared.parts) {
    const P = part.positions;
    const idx = part.indices;
    const vCount = P.length / 3;
    const sx = new Float32Array(vCount);
    const sy = new Float32Array(vCount);
    const valid = new Uint8Array(vCount);
    for (let v = 0; v < vCount; v++) {
      const py = P[v * 3 + 1];
      const s = (py - groundY) / ly;
      const gx = P[v * 3] - lx * s;
      const gz = P[v * 3 + 2] - lz * s;
      const dx = gx - ex, dy = groundY - ey, dz = gz - ez;
      const xr = dx * rx + dy * ry + dz * rz;
      const yu = dx * ux + dy * uy + dz * uz;
      const zf = dx * fx + dy * fy + dz * fz;
      if (zf <= 0.1) continue;
      sx[v] = (xr / zf) * projX + hw;
      sy[v] = hh - (yu / zf) * projY;
      valid[v] = 1;
    }
    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      if (!valid[i0] || !valid[i1] || !valid[i2]) continue;
      const ax = sx[i0], ay = sy[i0], bx = sx[i1], by = sy[i1], cx = sx[i2], cy = sy[i2];
      const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area2) < 1e-9) continue;
      const sg = area2 < 0 ? 1 : -1;
      let minX = Math.floor(Math.min(ax, bx, cx));
      let maxX = Math.ceil(Math.max(ax, bx, cx));
      let minY = Math.floor(Math.min(ay, by, cy));
      let maxY = Math.ceil(Math.max(ay, by, cy));
      if (minX < 0) minX = 0;
      if (minY < 0) minY = 0;
      if (maxX >= w) maxX = w - 1;
      if (maxY >= h) maxY = h - 1;
      if (minX > maxX || minY > maxY) continue;
      const dx0 = cx - bx, dy0 = cy - by;
      const dx1 = ax - cx, dy1 = ay - cy;
      const dx2 = bx - ax, dy2 = by - ay;
      const startX = minX + 0.5, startY = minY + 0.5;
      let row0 = sg * ((startX - bx) * dy0 - (startY - by) * dx0);
      let row1 = sg * ((startX - cx) * dy1 - (startY - cy) * dx1);
      let row2 = sg * ((startX - ax) * dy2 - (startY - ay) * dx2);
      const stepX0 = sg * dy0, stepY0 = -sg * dx0;
      const stepX1 = sg * dy1, stepY1 = -sg * dx1;
      const stepX2 = sg * dy2, stepY2 = -sg * dx2;
      for (let y = minY; y <= maxY; y++) {
        let e0 = row0, e1 = row1, e2 = row2;
        const off = y * w;
        for (let x = minX; x <= maxX; x++) {
          if (e0 >= 0 && e1 >= 0 && e2 >= 0) buf[off + x] = 1;
          e0 += stepX0;
          e1 += stepX1;
          e2 += stepX2;
        }
        row0 += stepY0;
        row1 += stepY1;
        row2 += stepY2;
      }
    }
  }
  const radius = Math.max(2, Math.round(w * 0.0075));
  const tmp = new Float32Array(w * h);
  // Two-pass separable box blur (~triangle kernel) is plenty for a soft contact shadow.
  boxBlurH(buf, tmp, w, h, radius);
  boxBlurV(tmp, buf, w, h, radius);
  return buf;
}

// ---------------------------------------------------------------------------
// Backdrop (display-space sRGB, 0..1) with analytic ground + contact shadow
// ---------------------------------------------------------------------------

function buildBackdrop(
  prepared: PreparedScene,
  camera: Camera,
  w: number,
  h: number,
  groundY: number,
  shadow: Float32Array | null,
  out: Float32Array,
  allowGround = true,
): void {
  const bg = prepared.background;
  const edge: Rgb = [bg[0] * 0.42, bg[1] * 0.46, bg[2] * 0.54];
  const mid: Rgb = [
    Math.min(1, bg[0] * 1.05 + 0.035),
    Math.min(1, bg[1] * 1.08 + 0.045),
    Math.min(1, bg[2] * 1.1 + 0.06),
  ];
  const groundCol: Rgb = [
    Math.min(1, bg[0] * 1.15 + 0.055),
    Math.min(1, bg[1] * 1.12 + 0.065),
    Math.min(1, bg[2] * 1.1 + 0.07),
  ];
  const shadowCol: Rgb = [bg[0] * 0.16, bg[1] * 0.19, bg[2] * 0.23];

  const size = prepared.bounds.size;
  const center = prepared.bounds.center;
  const groundRadius = Math.max(0.5, Math.hypot(size[0], size[2]) * 0.74 + 0.2);
  const groundOn = allowGround && camera.eye[1] > groundY + 1e-3;

  const [ex, ey, ez] = camera.eye;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const [fx, fy, fz] = camera.forward;
  const aspect = camera.aspect;
  const tanHalf = camera.tanHalf;
  const invW = 1 / w, invH = 1 / h;
  // Separable studio glow: exp(-(gx²+gy²)*2.6) = glowX[x] * glowY[y].
  const glowX = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const gx = ((x + 0.5) * invW - 0.5) * aspect * 0.92;
    glowX[x] = Math.exp(-gx * gx * 2.6);
  }

  for (let y = 0; y < h; y++) {
    const ny = (y + 0.5) * invH;
    const ndcY = (1 - ny * 2) * tanHalf;
    const gy = ny - 0.45;
    const glowY = Math.exp(-gy * gy * 2.6);
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5) * invW;
      const glow = glowX[x] * glowY;
      const vfade = 0.84 + 0.16 * (1 - ny);
      let cr = (edge[0] + (mid[0] - edge[0]) * glow) * vfade;
      let cg = (edge[1] + (mid[1] - edge[1]) * glow) * vfade;
      let cb = (edge[2] + (mid[2] - edge[2]) * glow) * vfade;

      if (groundOn) {
        const ndcX = (nx * 2 - 1) * tanHalf * aspect;
        const dx = fx + rx * ndcX + ux * ndcY;
        const dy = fy + ry * ndcX + uy * ndcY;
        const dz = fz + rz * ndcX + uz * ndcY;
        if (dy < -1e-6) {
          const t = (groundY - ey) / dy;
          if (t > 0) {
            const hx = ex + dx * t, hz = ez + dz * t;
            const ddx = hx - center[0], ddz = hz - center[2];
            const radial = Math.sqrt(ddx * ddx + ddz * ddz) / groundRadius;
            const fade = 1 - smoothstep(0.4, 1.0, radial);
            if (fade > 0.001) {
              const k = fade * 0.9;
              cr += (groundCol[0] - cr) * k;
              cg += (groundCol[1] - cg) * k;
              cb += (groundCol[2] - cb) * k;
              if (shadow) {
                const sh = shadow[y * w + x];
                if (sh > 0.002) {
                  const sk = Math.min(1, sh) * 0.66 * fade;
                  cr += (shadowCol[0] - cr) * sk;
                  cg += (shadowCol[1] - cg) * sk;
                  cb += (shadowCol[2] - cb) * sk;
                }
              }
            }
          }
        }
      }
      const o = (y * w + x) * 3;
      out[o] = cr;
      out[o + 1] = cg;
      out[o + 2] = cb;
    }
  }
}

// ---------------------------------------------------------------------------
// View renderer
// ---------------------------------------------------------------------------

export function renderViewPrepared(prepared: PreparedScene, opts: ViewOptions): RenderedImage {
  const W = Math.max(8, Math.floor(opts.width));
  const H = Math.max(8, Math.floor(opts.height));
  const ssaa = Math.max(1, Math.min(4, Math.round(opts.ssaa ?? 2)));
  const mode: RenderMode = opts.mode ?? "beauty";
  const directSrgb = mode === "normals" || mode === "albedo" || mode === "uv" || mode === "wireframe";
  const ssaoOn = opts.ssao !== false && (mode === "beauty" || mode === "clay");
  const lineWidth = opts.lineWidth ?? Math.max(0.85, ssaa * 0.8);
  const RW = W * ssaa, RH = H * ssaa;
  const fov = opts.fov ?? 30;
  const fill = opts.fill ?? 0.84;
  const camera = makeCamera(
    prepared.bounds,
    prepared.parts.map((p) => p.positions),
    opts.azimuth ?? -35,
    opts.elevation ?? 20,
    fov,
    W / H,
    fill,
  );
  const largest = Math.max(prepared.bounds.size[0], prepared.bounds.size[1], prepared.bounds.size[2]);
  const groundY = prepared.bounds.min[1] - Math.max(1e-4, largest * 1e-4);

  // Camera-relative lighting rig.
  const [fx, fy, fz] = camera.forward;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const lightDir = (a: number, b: number, c: number): Vec3 =>
    normalize([rx * a + ux * b + fx * c, ry * a + uy * b + fy * c, rz * a + uz * b + fz * c]);
  const keyDir = lightDir(-0.52, 0.72, -0.62);
  const fillDir = lightDir(0.78, 0.16, -0.36);
  const rimDir = lightDir(-0.22, 0.52, 0.86);
  const keyR = 1.0 * 2.15, keyG = 0.94 * 2.15, keyB = 0.84 * 2.15;
  const fillR = 0.55 * 0.62, fillG = 0.72 * 0.62, fillB = 1.0 * 0.62;
  const rimR = 0.62 * 1.25, rimG = 0.8 * 1.25, rimB = 1.0 * 1.25;

  // Backdrop + shadow.
  const shadowOn = mode === "beauty" && opts.ground !== false && opts.shadow !== false && keyDir[1] > 0.08;
  const shadow = shadowOn ? buildShadowBuffer(prepared, camera, W, H, keyDir, groundY) : null;
  const bgBuf = new Float32Array(W * H * 3);
  buildBackdrop(prepared, camera, W, H, groundY, shadow, bgBuf, mode === "beauty" || mode === "clay");

  const color = new Float32Array(RW * RH * 3);
  const depth = new Float32Array(RW * RH).fill(Infinity);

  const [ex, ey, ez] = camera.eye;
  const projX = RW * 0.5 / (camera.tanHalf * camera.aspect);
  const projY = RH * 0.5 / camera.tanHalf;
  const halfW = RW * 0.5, halfH = RH * 0.5;
  const near = 0.05;

  const skyR = 0.17, skyG = 0.23, skyB = 0.32;
  const grR = 0.16, grG = 0.11, grB = 0.08;

  // Camera basis scalars for projection.
  const crx = camera.right[0], cry = camera.right[1], crz = camera.right[2];
  const cux = camera.up[0], cuy = camera.up[1], cuz = camera.up[2];
  const cfx = camera.forward[0], cfy = camera.forward[1], cfz = camera.forward[2];

  for (const part of prepared.parts) {
    const P = part.positions;
    const Nn = part.normals;
    const idx = part.indices;
    const vCount = P.length / 3;
    const mat = prepared.materials[part.material];
    const px = new Float32Array(vCount);
    const py = new Float32Array(vCount);
    const pz = new Float32Array(vCount);
    for (let v = 0; v < vCount; v++) {
      const dx = P[v * 3] - ex, dy = P[v * 3 + 1] - ey, dz = P[v * 3 + 2] - ez;
      const xr = dx * crx + dy * cry + dz * crz;
      const yu = dx * cux + dy * cuy + dz * cuz;
      const zf = dx * cfx + dy * cfy + dz * cfz;
      pz[v] = zf;
      if (zf > near) {
        px[v] = (xr / zf) * projX + halfW;
        py[v] = halfH - (yu / zf) * projY;
      } else {
        px[v] = -1e9;
        py[v] = -1e9;
      }
    }

    const clay = mode === "clay";
    const mr = clay ? 0.62 : mat.r, mg = clay ? 0.64 : mat.g, mb = clay ? 0.68 : mat.b;
    const mdiff = clay ? 1 : 1 - mat.metal;
    const mamb = clay ? 1.25 : mdiff + mat.metal * 1.25;
    const f0r = clay ? 0.04 : mat.f0r, f0g = clay ? 0.04 : mat.f0g, f0b = clay ? 0.04 : mat.f0b;
    const specLut = clay ? CLAY_SPEC_LUT : mat.specLut;
    const er = clay ? 0 : mat.er, eg = clay ? 0 : mat.eg, eb = clay ? 0 : mat.eb;
    const doubleSided = mat.doubleSided;
    const texLut = mat.tex !== null && (mode === "beauty" || mode === "albedo") ? getTextureLut(mat.tex) : null;

    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
      const z0 = pz[i0], z1 = pz[i1], z2 = pz[i2];
      if (z0 <= near || z1 <= near || z2 <= near) continue;
      const ax = px[i0], ay = py[i0];
      const bx = px[i1], by = py[i1];
      const cx = px[i2], cy = py[i2];
      const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const front = area2 < 0;
      if (!front && !doubleSided) continue;
      const absArea = front ? -area2 : area2;
      if (absArea < 1e-9) continue;

      let minX = Math.floor(Math.min(ax, bx, cx));
      let maxX = Math.ceil(Math.max(ax, bx, cx));
      let minY = Math.floor(Math.min(ay, by, cy));
      let maxY = Math.ceil(Math.max(ay, by, cy));
      if (minX < 0) minX = 0;
      if (minY < 0) minY = 0;
      if (maxX >= RW) maxX = RW - 1;
      if (maxY >= RH) maxY = RH - 1;
      if (minX > maxX || minY > maxY) continue;

      const sg = front ? 1 : -1;
      const dx0 = cx - bx, dy0 = cy - by;
      const dx1 = ax - cx, dy1 = ay - cy;
      const dx2 = bx - ax, dy2 = by - ay;
      const startX = minX + 0.5, startY = minY + 0.5;
      let row0 = sg * ((startX - bx) * dy0 - (startY - by) * dx0);
      let row1 = sg * ((startX - cx) * dy1 - (startY - cy) * dx1);
      let row2 = sg * ((startX - ax) * dy2 - (startY - ay) * dx2);
      const stepX0 = sg * dy0, stepY0 = -sg * dx0;
      const stepX1 = sg * dy1, stepY1 = -sg * dx1;
      const stepX2 = sg * dy2, stepY2 = -sg * dx2;
      const invArea = 1 / absArea;
      const iz0 = 1 / z0, iz1 = 1 / z1, iz2 = 1 / z2;
      // Edge heights (render pixels) for wireframe lines: distance to the opposite edge = bary * height.
      let h0 = 1e9, h1 = 1e9, h2 = 1e9;
      if (mode === "wireframe") {
        const l0 = Math.hypot(cx - bx, cy - by);
        const l1 = Math.hypot(ax - cx, ay - cy);
        const l2 = Math.hypot(bx - ax, by - ay);
        if (l0 > 1e-9) h0 = absArea / l0;
        if (l1 > 1e-9) h1 = absArea / l1;
        if (l2 > 1e-9) h2 = absArea / l2;
      }

      const wx0 = P[i0 * 3], wy0 = P[i0 * 3 + 1], wz0 = P[i0 * 3 + 2];
      const wx1 = P[i1 * 3], wy1 = P[i1 * 3 + 1], wz1 = P[i1 * 3 + 2];
      const wx2 = P[i2 * 3], wy2 = P[i2 * 3 + 1], wz2 = P[i2 * 3 + 2];
      const nx0 = Nn[i0 * 3], ny0 = Nn[i0 * 3 + 1], nz0 = Nn[i0 * 3 + 2];
      const nx1 = Nn[i1 * 3], ny1 = Nn[i1 * 3 + 1], nz1 = Nn[i1 * 3 + 2];
      const nx2 = Nn[i2 * 3], ny2 = Nn[i2 * 3 + 1], nz2 = Nn[i2 * 3 + 2];

      for (let y = minY; y <= maxY; y++) {
        let e0 = row0, e1 = row1, e2 = row2;
        const rowIdx = y * RW;
        for (let x = minX; x <= maxX; x++) {
          if (e0 >= 0 && e1 >= 0 && e2 >= 0) {
            const b0 = e0 * invArea, b1 = e1 * invArea, b2 = e2 * invArea;
            const iz = b0 * iz0 + b1 * iz1 + b2 * iz2;
            const zf = 1 / iz;
            const idxPix = rowIdx + x;
            if (zf < depth[idxPix]) {
              const w0 = b0 * iz0 * zf, w1 = b1 * iz1 * zf, w2 = b2 * iz2 * zf;
              const wx = w0 * wx0 + w1 * wx1 + w2 * wx2;
              const wy = w0 * wy0 + w1 * wy1 + w2 * wy2;
              const wz = w0 * wz0 + w1 * wz1 + w2 * wz2;
              let nx = w0 * nx0 + w1 * nx1 + w2 * nx2;
              let ny = w0 * ny0 + w1 * ny1 + w2 * ny2;
              let nz = w0 * nz0 + w1 * nz1 + w2 * nz2;
              const nlen = Math.sqrt(nx * nx + ny * ny + nz * nz);
              if (nlen > 1e-9) {
                const inv = 1 / nlen;
                nx *= inv;
                ny *= inv;
                nz *= inv;
              } else {
                nx = 0;
                ny = 1;
                nz = 0;
              }
              let vx = ex - wx, vy = ey - wy, vz = ez - wz;
              const vlen = Math.sqrt(vx * vx + vy * vy + vz * vz);
              if (vlen > 1e-9) {
                const inv = 1 / vlen;
                vx *= inv;
                vy *= inv;
                vz *= inv;
              }
              if (doubleSided && nx * vx + ny * vy + nz * vz < 0) {
                nx = -nx;
                ny = -ny;
                nz = -nz;
              }
              const ndv = Math.max(0, nx * vx + ny * vy + nz * vz);

              // Optional procedural texture (box-projected 0.5 m tiles) for beauty/albedo.
              let pat = 1;
              if (texLut !== null) {
                const ta = nx < 0 ? -nx : nx, tb = ny < 0 ? -ny : ny, tc = nz < 0 ? -nz : nz;
                let tu: number, tv: number;
                if (tb >= ta && tb >= tc) { tu = wx * 0.5; tv = wz * 0.5; }
                else if (ta >= tc) { tu = wz * 0.5; tv = wy * 0.5; }
                else { tu = wx * 0.5; tv = wy * 0.5; }
                // Bilinear sample of the tileable LUT (period 1).
                const fx = tu * TEX_LUT_SIZE - 0.5, fy = tv * TEX_LUT_SIZE - 0.5;
                const ix = Math.floor(fx), iy = Math.floor(fy);
                const ax = fx - ix, ay = fy - iy;
                const ix0 = ix & TEX_LUT_MASK, iy0 = (iy & TEX_LUT_MASK) << 8;
                const ix1 = (ix0 + 1) & TEX_LUT_MASK, iy1 = (((iy & TEX_LUT_MASK) + 1) & TEX_LUT_MASK) << 8;
                const v00 = texLut[iy0 | ix0], v10 = texLut[iy0 | ix1];
                const v01 = texLut[iy1 | ix0], v11 = texLut[iy1 | ix1];
                const top = v00 + (v10 - v00) * ax;
                const bot = v01 + (v11 - v01) * ax;
                pat = top + (bot - top) * ay;
              }

              let outR: number, outG: number, outB: number;
              if (mode === "normals") {
                outR = nx * 0.5 + 0.5;
                outG = ny * 0.5 + 0.5;
                outB = nz * 0.5 + 0.5;
              } else if (mode === "albedo") {
                outR = mat.sr * pat;
                outG = mat.sg * pat;
                outB = mat.sb * pat;
              } else if (mode === "uv") {
                // Procedural box-projected UVs (dominant normal axis) with a 0.5 m checker.
                const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
                let u: number, v: number;
                if (ay >= ax && ay >= az) { u = wx * 0.5; v = wz * 0.5; }
                else if (ax >= az) { u = wz * 0.5; v = wy * 0.5; }
                else { u = wx * 0.5; v = wy * 0.5; }
                const cu = Math.floor(u * 2), cv = Math.floor(v * 2);
                const chk = ((cu + cv) & 1) === 0;
                let cr = chk ? 0.86 : 0.22, cg = chk ? 0.80 : 0.30, cb = chk ? 0.66 : 0.42;
                const fu = u * 2 - cu, fv = v * 2 - cv;
                if (fu < 0.045 || fv < 0.045) { cr = 0.98; cg = 0.95; cb = 0.84; }
                const shade = 0.58 + 0.42 * Math.max(0, nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2]);
                outR = cr * shade;
                outG = cg * shade;
                outB = cb * shade;
              } else if (mode === "wireframe") {
                const edge = Math.min(b0 * h0, b1 * h1, b2 * h2);
                if (edge < lineWidth) {
                  outR = 0.96;
                  outG = 0.86;
                  outB = 0.50;
                } else {
                  const shade = 0.30 + 0.55 * Math.max(0, nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2]) + 0.18 * (0.5 + 0.5 * ny);
                  outR = mat.sr * shade;
                  outG = mat.sg * shade;
                  outB = mat.sb * shade;
                }
              } else {
                // Hemisphere ambient.
                const hemi = 0.5 + 0.5 * ny;
                const g0 = 1 - hemi;
                outR = mr * mamb * (skyR * hemi + grR * g0) + er;
                outG = mg * mamb * (skyG * hemi + grG * g0) + eg;
                outB = mb * mamb * (skyB * hemi + grB * g0) + eb;
              }
              if (mode === "beauty" || mode === "clay") {

              // Key light (warm) + specular.
              const ndlKey = nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2];
              if (ndlKey > 0) {
                outR += mr * mdiff * keyR * ndlKey;
                outG += mg * mdiff * keyG * ndlKey;
                outB += mb * mdiff * keyB * ndlKey;
                let hx = keyDir[0] + vx, hy = keyDir[1] + vy, hz = keyDir[2] + vz;
                const hl = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
                hx *= hl; hy *= hl; hz *= hl;
                const ndh = nx * hx + ny * hy + nz * hz;
                const sp = sampleSpecLut(specLut, ndh);
                outR += f0r * keyR * sp;
                outG += f0g * keyG * sp;
                outB += f0b * keyB * sp;
              }

              // Fill light (cool, low).
              const ndlFill = nx * fillDir[0] + ny * fillDir[1] + nz * fillDir[2];
              if (ndlFill > 0) {
                outR += mr * mdiff * fillR * ndlFill;
                outG += mg * mdiff * fillG * ndlFill;
                outB += mb * mdiff * fillB * ndlFill;
                let hx = fillDir[0] + vx, hy = fillDir[1] + vy, hz = fillDir[2] + vz;
                const hl = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
                hx *= hl; hy *= hl; hz *= hl;
                const ndh = nx * hx + ny * hy + nz * hz;
                const sp = sampleSpecLut(specLut, ndh);
                outR += f0r * fillR * sp;
                outG += f0g * fillG * sp;
                outB += f0b * fillB * sp;
              }

              // Rim light (cool from behind) + specular.
              const ndlRim = nx * rimDir[0] + ny * rimDir[1] + nz * rimDir[2];
              if (ndlRim > 0) {
                outR += mr * mdiff * rimR * ndlRim;
                outG += mg * mdiff * rimG * ndlRim;
                outB += mb * mdiff * rimB * ndlRim;
                let hx = rimDir[0] + vx, hy = rimDir[1] + vy, hz = rimDir[2] + vz;
                const hl = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
                hx *= hl; hy *= hl; hz *= hl;
                const ndh = nx * hx + ny * hy + nz * hz;
                const sp = sampleSpecLut(specLut, ndh);
                outR += f0r * rimR * sp;
                outG += f0g * rimG * sp;
                outB += f0b * rimB * sp;
              }

              // Environment reflection: fake studio dome (sky above, warm floor below)
              // weighted by Schlick Fresnel so metals read as metal without an IBL.
              const rdot = 2 * ndv;
              const rfy = rdot * ny - vy;
              const upMix = smoothstep(-0.35, 0.65, rfy);
              const rfyPos = rfy > 0 ? rfy : 0;
              const rfy3 = rfyPos * rfyPos * rfyPos;
              const envR = 0.11 + (0.58 + 0.5 * rfy3) * upMix;
              const envG = 0.12 + (0.68 + 0.52 * rfy3) * upMix;
              const envB = 0.15 + (0.84 + 0.55 * rfy3) * upMix;
              const om = 1 - ndv;
              const om2 = om * om;
              const om5 = om2 * om2 * om;
              const envK = (0.42 + 0.58 * mat.metal) * (0.55 + 0.45 * (1 - mat.rough));
              outR += envR * (f0r + (1 - f0r) * om5) * envK;
              outG += envG * (f0g + (1 - f0g) * om5) * envK;
              outB += envB * (f0b + (1 - f0b) * om5) * envK;
              // Soft grazing sheen.
              const fres = om5 * (0.16 + 0.34 * (1 - mat.rough));
              outR += skyR * fres;
              outG += skyG * fres;
              outB += skyB * fres;
              if (pat !== 1) {
                outR *= pat;
                outG *= pat;
                outB *= pat;
              }
              }

              const o = idxPix * 3;
              if (directSrgb) {
                color[o] = outR < 0 ? 0 : outR > 1 ? 1 : outR;
                color[o + 1] = outG < 0 ? 0 : outG > 1 ? 1 : outG;
                color[o + 2] = outB < 0 ? 0 : outB > 1 ? 1 : outB;
              } else {
                color[o] = toneSrgb(outR);
                color[o + 1] = toneSrgb(outG);
                color[o + 2] = toneSrgb(outB);
              }
              depth[idxPix] = zf;
            }
          }
          e0 += stepX0;
          e1 += stepX1;
          e2 += stepX2;
        }
        row0 += stepY0;
        row1 += stepY1;
        row2 += stepY2;
      }
    }
  }

  // Screen-space ambient occlusion on the depth buffer (beauty/clay only).
  // 8 directions x 3 radii around each covered pixel; closer neighbours darken crevices.
  const aoBuf = ssaoOn ? new Float32Array(W * H).fill(1) : null;
  if (aoBuf) {
    const baseRadius = Math.max(2.5, Math.min(10, W * 0.0075));
    const dirs: Array<[number, number]> = [
      [1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071],
      [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071],
    ];
    const radii = [0.4, 0.7, 1.0];
    // Precompute integer pixel offsets for all 8 directions x 3 radii.
    const sampleCount = dirs.length * radii.length;
    const offX = new Int32Array(sampleCount);
    const offY = new Int32Array(sampleCount);
    const offW = new Float32Array(sampleCount);
    const radiusPx = baseRadius * ssaa;
    let si = 0;
    for (const [dx, dy] of dirs) {
      for (const r of radii) {
        offX[si] = Math.round(dx * r * radiusPx);
        offY[si] = Math.round(dy * r * radiusPx);
        offW[si] = r;
        si++;
      }
    }
    const half = ssaa >> 1;
    for (let y = 0; y < H; y++) {
      const scy = y * ssaa + half;
      const scx0 = half;
      for (let x = 0; x < W; x++) {
        const scx = x * ssaa + scx0;
        const row0 = scy * RW;
        const ref = depth[row0 + scx];
        if (ref >= 1e30) continue;
        let occ = 0;
        let weight = 0;
        const invDepthScale = 1 / Math.max(1e-4, ref * 0.16);
        for (let k = 0; k < sampleCount; k++) {
          const px = scx + offX[k];
          const py = scy + offY[k];
          if (px < 0 || py < 0 || px >= RW || py >= RH) continue;
          const nd = depth[py * RW + px];
          const w = offW[k];
          weight += w;
          if (nd < 1e30 && nd < ref - 1e-4) {
            const delta = (ref - nd) * invDepthScale;
            occ += (delta > 1 ? 1 : delta) * w;
          }
        }
        const ao = weight > 0 ? occ / weight : 0;
        const centerNear = depth[row0 + (scx + 1 < RW ? scx + 1 : scx)];
        const edgeBoost = centerNear < ref - 1e-4 ? 0.12 : 0;
        aoBuf[y * W + x] = Math.max(0.35, 1 - (ao * 0.85 + edgeBoost));
      }
    }
  }

  // Resolve supersamples to RGBA8 with a touch of dithering.
  const out = new Uint8Array(W * H * 4);
  const invSamples = 1 / (ssaa * ssaa);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let ar = 0, ag = 0, ab = 0;
      let covered = 0;
      for (let sy = 0; sy < ssaa; sy++) {
        const row = (y * ssaa + sy) * RW + x * ssaa;
        for (let sx = 0; sx < ssaa; sx++) {
          const idxPix = row + sx;
          if (depth[idxPix] < 1e30) {
            const o = idxPix * 3;
            ar += color[o];
            ag += color[o + 1];
            ab += color[o + 2];
            covered++;
          } else if (!opts.transparent) {
            const o = (y * W + x) * 3;
            ar += bgBuf[o];
            ag += bgBuf[o + 1];
            ab += bgBuf[o + 2];
          }
        }
      }
      const o = (y * W + x) * 4;
      if (covered === 0) {
        if (opts.transparent) {
          out[o] = 0;
          out[o + 1] = 0;
          out[o + 2] = 0;
          out[o + 3] = 0;
          continue;
        }
        ar *= invSamples;
        ag *= invSamples;
        ab *= invSamples;
      } else if (opts.transparent) {
        ar /= covered;
        ag /= covered;
        ab /= covered;
      } else {
        ar *= invSamples;
        ag *= invSamples;
        ab *= invSamples;
      }
      if (aoBuf && covered > 0) {
        const k = aoBuf[y * W + x];
        ar *= k;
        ag *= k;
        ab *= k;
      }
      const n1 = 0.06711056 * x + 0.00583715 * y;
      const ign = 52.9829189 * (n1 - Math.floor(n1));
      const dither = (ign - Math.floor(ign)) - 0.5;
      out[o] = Math.max(0, Math.min(255, Math.round(ar * 255 + dither)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round(ag * 255 + dither)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round(ab * 255 + dither)));
      out[o + 3] = opts.transparent ? Math.round((covered / (ssaa * ssaa)) * 255) : 255;
    }
  }
  return { width: W, height: H, rgba: out };
}

export function renderView(asset: CompiledAsset, opts: ViewOptions): RenderedImage {
  return renderViewPrepared(prepareScene(asset), opts);
}

// ---------------------------------------------------------------------------
// Hero shot
// ---------------------------------------------------------------------------

export interface HeroOptions {
  size?: number;
  ssaa?: number;
  azimuth?: number;
  elevation?: number;
  fov?: number;
  fill?: number;
  ssao?: boolean;
}

export function renderHero(asset: CompiledAsset, opts: HeroOptions = {}): RenderedImage {
  const size = opts.size ?? 1024;
  return renderViewPrepared(prepareScene(asset), {
    width: size,
    height: size,
    azimuth: opts.azimuth ?? -35,
    elevation: opts.elevation ?? 20,
    fov: opts.fov ?? 30,
    fill: opts.fill ?? 0.84,
    ssaa: opts.ssaa ?? 2,
    ground: true,
    shadow: true,
    ssao: opts.ssao ?? true,
  });
}

// ---------------------------------------------------------------------------
// Six-view turnaround sheet
// ---------------------------------------------------------------------------

export interface SheetOptions {
  tileWidth?: number;
  tileHeight?: number;
  ssaa?: number;
  fov?: number;
  glbBytes?: number;
  ssao?: boolean;
}

interface SheetView {
  label: string;
  azimuth: number;
  elevation: number;
}

const SHEET_VIEWS: SheetView[] = [
  { label: "01  THREE-QUARTER", azimuth: -35, elevation: 20 },
  { label: "02  FRONT", azimuth: 0, elevation: 8 },
  { label: "03  RIGHT", azimuth: 90, elevation: 8 },
  { label: "04  BACK", azimuth: 180, elevation: 8 },
  { label: "05  LEFT", azimuth: 270, elevation: 8 },
  { label: "06  TOP", azimuth: 0, elevation: 78 },
];

function formatInt(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function blendPixel(buf: Uint8Array, W: number, H: number, x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const o = (y * W + x) * 4;
  buf[o] = Math.round(buf[o] * (1 - a) + r * a);
  buf[o + 1] = Math.round(buf[o + 1] * (1 - a) + g * a);
  buf[o + 2] = Math.round(buf[o + 2] * (1 - a) + b * a);
  buf[o + 3] = 255;
}

function fillRect(buf: Uint8Array, W: number, H: number, x0: number, y0: number, w: number, h: number, r: number, g: number, b: number, a = 1): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) blendPixel(buf, W, H, x, y, r, g, b, a);
  }
}

function blitTile(dst: Uint8Array, DW: number, DH: number, tile: RenderedImage, x0: number, y0: number): void {
  for (let y = 0; y < tile.height; y++) {
    const dy = y0 + y;
    if (dy < 0 || dy >= DH) continue;
    const src = y * tile.width * 4;
    const base = (dy * DW + x0) * 4;
    dst.set(tile.rgba.subarray(src, src + tile.width * 4), base);
  }
  // Thin outline.
  const line: [number, number, number] = [255, 255, 255];
  for (let x = x0; x < x0 + tile.width; x++) {
    blendPixel(dst, DW, DH, x, y0, line[0], line[1], line[2], 0.09);
    blendPixel(dst, DW, DH, x, y0 + tile.height - 1, line[0], line[1], line[2], 0.05);
  }
  for (let y = y0; y < y0 + tile.height; y++) {
    blendPixel(dst, DW, DH, x0, y, line[0], line[1], line[2], 0.09);
    blendPixel(dst, DW, DH, x0 + tile.width - 1, y, line[0], line[1], line[2], 0.05);
  }
}

export function renderTurnaroundSheet(asset: CompiledAsset, opts: SheetOptions = {}): RenderedImage {
  const prepared = prepareScene(asset);
  const tileW = Math.max(200, Math.floor(opts.tileWidth ?? 560));
  const tileH = Math.max(150, Math.floor(opts.tileHeight ?? 400));
  const ssaa = opts.ssaa ?? 2;
  const fov = opts.fov ?? 28;
  const cols = 3, rows = 2;
  const margin = 24, gap = 16, headerH = 84, footerH = 44;
  const W = margin * 2 + cols * tileW + (cols - 1) * gap;
  const H = headerH + rows * tileH + (rows - 1) * gap + footerH;
  const sheet = new Uint8Array(W * H * 4);

  // Sheet backdrop: subtle vertical gradient derived from asset backdrop.
  const bg = prepared.background;
  const top: Rgb = [Math.min(255, Math.round(bg[0] * 255 * 0.82 + 4)), Math.min(255, Math.round(bg[1] * 255 * 0.82 + 6)), Math.min(255, Math.round(bg[2] * 255 * 0.82 + 9))];
  const bot: Rgb = [Math.round(bg[0] * 255 * 0.46 + 2), Math.round(bg[1] * 255 * 0.46 + 3), Math.round(bg[2] * 255 * 0.46 + 5)];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(top[0] + (bot[0] - top[0]) * t);
    const g = Math.round(top[1] + (bot[1] - top[1]) * t);
    const b = Math.round(top[2] + (bot[2] - top[2]) * t);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      sheet[o] = r;
      sheet[o + 1] = g;
      sheet[o + 2] = b;
      sheet[o + 3] = 255;
    }
  }

  // Tiles.
  for (let i = 0; i < SHEET_VIEWS.length; i++) {
    const view = SHEET_VIEWS[i];
    const col = i % cols, row = Math.floor(i / cols);
    const x0 = margin + col * (tileW + gap);
    const y0 = headerH + row * (tileH + gap);
    const tile = renderViewPrepared(prepared, {
      width: tileW,
      height: tileH,
      azimuth: view.azimuth,
      elevation: view.elevation,
      fov,
      fill: 0.84,
      ssaa,
      ground: true,
      shadow: true,
      ssao: opts.ssao ?? true,
    });
    blitTile(sheet, W, H, tile, x0, y0);
    drawText(sheet, W, H, view.label, x0 + 14, y0 + tileH - 28, {
      scale: 2,
      color: [212, 224, 236],
      shadow: [6, 10, 14],
    });
  }

  // Header.
  const accent: [number, number, number] = [224, 169, 72];
  fillRect(sheet, W, H, margin, 24, 6, 32, accent[0], accent[1], accent[2]);
  const stats = asset.stats;
  const line1 = `${formatInt(stats.triangles)} TRIS  ·  ${formatInt(stats.vertices)} VERTS  ·  ${stats.parts} PARTS`;
  const line2Parts = [`${stats.materials} MATERIALS`, `${stats.nodes} NODES`];
  if (opts.glbBytes !== undefined) line2Parts.unshift(`${(opts.glbBytes / 1024).toFixed(1)} KB GLB`);
  const line2 = line2Parts.join("  ·  ");
  const statsW = Math.max(textWidth(line1, 2), textWidth(line2, 2));
  const titleText = asset.title.toUpperCase();
  const availTitle = W - margin * 2 - 18 - statsW - 24;
  let titleScale = 3;
  while (titleScale > 1 && textWidth(titleText, titleScale) > availTitle) titleScale--;
  const titleX = margin + 18;
  drawText(sheet, W, H, titleText, titleX, 20, {
    scale: titleScale,
    color: [236, 242, 248],
  });
  const subtitle = `TIDEFORGE 0.1.0  ·  GLTF 2.0 BINARY  ·  +Y UP  ·  ${asset.units.toUpperCase()}`;
  const subtitleScale = textWidth(subtitle, 2) <= availTitle ? 2 : 1;
  drawText(sheet, W, H, subtitle, titleX, subtitleScale === 2 ? (titleScale === 3 ? 51 : 44) : 54, {
    scale: subtitleScale,
    color: [139, 160, 180],
  });
  drawText(sheet, W, H, line1, W - margin, 24, {
    scale: 2,
    color: [226, 234, 242],
    align: "right",
  });
  drawText(sheet, W, H, line2, W - margin, 50, {
    scale: 2,
    color: [167, 186, 204],
    align: "right",
  });

  // Footer.
  const footerY = H - 30;
  const size = asset.bounds.size;
  const dims = `${size[0].toFixed(2)} × ${size[1].toFixed(2)} × ${size[2].toFixed(2)}`;
  const footerRight = `BOUNDS ${dims} ${asset.units === "meters" ? "M" : asset.units.toUpperCase()}`;
  drawText(sheet, W, H, "PROCEDURAL GLB  ·  SEED-FREE DETERMINISTIC BUILD", margin, footerY, {
    scale: 2,
    color: [118, 139, 158],
  });
  drawText(sheet, W, H, footerRight, W - margin, footerY, {
    scale: 2,
    color: [118, 139, 158],
    align: "right",
  });
  return { width: W, height: H, rgba: sheet };
}

// ---------------------------------------------------------------------------
// Diagnostic sheet (wireframe / normals / albedo / UV checker) and ASCII
// ---------------------------------------------------------------------------

export interface DiagnosticSheetOptions {
  tileWidth?: number;
  tileHeight?: number;
  ssaa?: number;
  glbBytes?: number;
}

const DIAG_VIEWS: Array<{ label: string; mode: RenderMode }> = [
  { label: "01  WIREFRAME", mode: "wireframe" },
  { label: "02  NORMALS", mode: "normals" },
  { label: "03  ALBEDO", mode: "albedo" },
  { label: "04  UV CHECKER", mode: "uv" },
];

export function renderDiagnosticSheet(asset: CompiledAsset, opts: DiagnosticSheetOptions = {}): RenderedImage {
  const prepared = prepareScene(asset);
  const tileW = Math.max(200, Math.floor(opts.tileWidth ?? 560));
  const tileH = Math.max(150, Math.floor(opts.tileHeight ?? 400));
  const ssaa = opts.ssaa ?? 2;
  const cols = 2, rows = 2;
  const margin = 24, gap = 16, headerH = 76, footerH = 40;
  const W = margin * 2 + cols * tileW + (cols - 1) * gap;
  const H = headerH + rows * tileH + (rows - 1) * gap + footerH;
  const sheet = new Uint8Array(W * H * 4);

  const bg = prepared.background;
  const top: Rgb = [Math.min(255, Math.round(bg[0] * 255 * 0.82 + 4)), Math.min(255, Math.round(bg[1] * 255 * 0.82 + 6)), Math.min(255, Math.round(bg[2] * 255 * 0.82 + 9))];
  const bot: Rgb = [Math.round(bg[0] * 255 * 0.46 + 2), Math.round(bg[1] * 255 * 0.46 + 3), Math.round(bg[2] * 255 * 0.46 + 5)];
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = Math.round(top[0] + (bot[0] - top[0]) * t);
    const g = Math.round(top[1] + (bot[1] - top[1]) * t);
    const b = Math.round(top[2] + (bot[2] - top[2]) * t);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      sheet[o] = r;
      sheet[o + 1] = g;
      sheet[o + 2] = b;
      sheet[o + 3] = 255;
    }
  }

  for (let i = 0; i < DIAG_VIEWS.length; i++) {
    const view = DIAG_VIEWS[i];
    const col = i % cols, row = Math.floor(i / cols);
    const x0 = margin + col * (tileW + gap);
    const y0 = headerH + row * (tileH + gap);
    const tile = renderViewPrepared(prepared, {
      width: tileW,
      height: tileH,
      azimuth: -35,
      elevation: 20,
      fov: 28,
      fill: 0.84,
      ssaa,
      ground: false,
      shadow: false,
      mode: view.mode,
    });
    blitTile(sheet, W, H, tile, x0, y0);
    fillRect(sheet, W, H, x0 + 8, y0 + tileH - 34, textWidth(view.label, 2) + 16, 26, 8, 12, 16, 0.72);
    drawText(sheet, W, H, view.label, x0 + 16, y0 + tileH - 28, {
      scale: 2,
      color: [236, 242, 248],
    });
  }

  const accent: [number, number, number] = [224, 169, 72];
  fillRect(sheet, W, H, margin, 22, 6, 30, accent[0], accent[1], accent[2]);
  const stats = asset.stats;
  const title = `${asset.title.toUpperCase()}  ·  DIAGNOSTICS`;
  let titleScale = 3;
  const line1 = `${formatInt(stats.triangles)} TRIS  ·  ${formatInt(stats.vertices)} VERTS  ·  ${stats.parts} PARTS`;
  const availTitle = W - margin * 2 - 18 - Math.max(textWidth(line1, 2), textWidth("DIAGNOSTIC VIEWS", 2)) - 24;
  while (titleScale > 1 && textWidth(title, titleScale) > availTitle) titleScale--;
  drawText(sheet, W, H, title, margin + 18, 18, { scale: titleScale, color: [236, 242, 248] });
  const subParts = ["TIDEFORGE 0.1.0", "DIAGNOSTIC VIEWS"];
  if (opts.glbBytes !== undefined) subParts.push(`${(opts.glbBytes / 1024).toFixed(1)} KB GLB`);
  drawText(sheet, W, H, subParts.join("  ·  "), margin + 18, titleScale === 3 ? 48 : 42, {
    scale: 2,
    color: [139, 160, 180],
  });
  drawText(sheet, W, H, line1, W - margin, 24, { scale: 2, color: [226, 234, 242], align: "right" });
  drawText(sheet, W, H, "SANITY CHECKS FOR AGENTS", W - margin, 50, { scale: 2, color: [167, 186, 204], align: "right" });
  drawText(sheet, W, H, "WIREFRAME  ·  NORMALS  ·  ALBEDO  ·  PROCEDURAL UV CHECKER", margin, H - 28, {
    scale: 2,
    color: [118, 139, 158],
  });
  return { width: W, height: H, rgba: sheet };
}

export interface AsciiOptions {
  width?: number;
  azimuth?: number;
  elevation?: number;
  mode?: RenderMode;
}

/** Compact ASCII preview for terminals and token-frugal agent inspection. */
export function renderAscii(asset: CompiledAsset, opts: AsciiOptions = {}): string {
  const cols = Math.max(16, Math.min(160, Math.floor(opts.width ?? 64)));
  const rows = Math.max(8, Math.round(cols * 0.42));
  const pxW = cols, pxH = rows * 2;
  const img = renderViewPrepared(prepareScene(asset), {
    width: pxW,
    height: pxH,
    azimuth: opts.azimuth ?? -35,
    elevation: opts.elevation ?? 20,
    fov: 30,
    fill: 0.88,
    ssaa: 2,
    ground: false,
    shadow: false,
    mode: opts.mode ?? "clay",
    transparent: true,
    ssao: false,
  });
  const ramp = ".:-=+*#%@";
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const p0 = ((r * 2) * pxW + c) * 4;
      const p1 = ((r * 2 + 1) * pxW + c) * 4;
      const a0 = img.rgba[p0 + 3], a1 = img.rgba[p1 + 3];
      const cov = (a0 + a1) / 510;
      if (cov < 0.2) {
        line += " ";
        continue;
      }
      const lum = (i: number): number =>
        (0.2126 * img.rgba[i] + 0.7152 * img.rgba[i + 1] + 0.0722 * img.rgba[i + 2]) / 255;
      const wsum = a0 + a1;
      const l = wsum > 0 ? (lum(p0) * a0 + lum(p1) * a1) / wsum : 0;
      const idx = Math.min(ramp.length - 1, Math.max(0, Math.floor(Math.pow(l, 0.75) * ramp.length)));
      line += cov < 0.45 ? "." : ramp[idx];
    }
    lines.push(line.replace(/\s+$/, ""));
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  while (lines.length > 0 && lines[0] === "") lines.shift();
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Bitmap font (5x7) for preview sheets
// ---------------------------------------------------------------------------

// Tiny 5x7 bitmap font for preview sheets (uppercase + digits + punctuation).

const GLYPHS: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "01100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  "/": ["00001", "00001", "00010", "00100", "01000", "10000", "10000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "·": ["00000", "00000", "00000", "01100", "01100", "00000", "00000"],
  "%": ["11001", "11001", "00010", "00100", "01000", "10011", "10011"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  "#": ["01010", "01010", "11111", "01010", "11111", "01010", "01010"],
  "×": ["00000", "10001", "01010", "00100", "01010", "10001", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;

export function textWidth(text: string, scale: number): number {
  if (text.length === 0) return 0;
  return text.length * (GLYPH_WIDTH + 1) * scale - scale;
}

export interface TextDrawOptions {
  scale?: number;
  color: [number, number, number];
  align?: "left" | "right";
  shadow?: [number, number, number] | null;
}

/** Draw uppercase text into an RGBA buffer. Returns the x advance in pixels. */
export function drawText(
  rgba: Uint8Array,
  width: number,
  height: number,
  text: string,
  x: number,
  y: number,
  opts: TextDrawOptions,
): number {
  const scale = Math.max(1, Math.floor(opts.scale ?? 1));
  const upper = text.toUpperCase();
  const totalW = textWidth(upper, scale);
  let startX = Math.round(x);
  if (opts.align === "right") startX -= totalW;
  const drawAt = (ox: number, oy: number, color: [number, number, number]): void => {
    for (let ci = 0; ci < upper.length; ci++) {
      const glyph = GLYPHS[upper[ci]] ?? GLYPHS[" "];
      const gx = startX + ox + ci * (GLYPH_WIDTH + 1) * scale;
      for (let row = 0; row < GLYPH_HEIGHT; row++) {
        const bits = glyph[row];
        for (let col = 0; col < GLYPH_WIDTH; col++) {
          if (bits[col] !== "1") continue;
          const px0 = gx + col * scale;
          const py0 = Math.round(y) + oy + row * scale;
          for (let sy = 0; sy < scale; sy++) {
            const py = py0 + sy;
            if (py < 0 || py >= height) continue;
            for (let sx = 0; sx < scale; sx++) {
              const px = px0 + sx;
              if (px < 0 || px >= width) continue;
              const idx = (py * width + px) * 4;
              rgba[idx] = color[0];
              rgba[idx + 1] = color[1];
              rgba[idx + 2] = color[2];
              rgba[idx + 3] = 255;
            }
          }
        }
      }
    }
  };
  if (opts.shadow) drawAt(1, 1, opts.shadow);
  drawAt(0, 0, opts.color);
  return totalW;
}

// ---------------------------------------------------------------------------
// PNG encoder (RGBA8, Paeth-filtered, zlib)
// ---------------------------------------------------------------------------

// Zero-dependency PNG encoder (RGBA8, Paeth-filtered, zlib via node:zlib).


const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length), false);
  return out;
}

/** Encode RGBA8 pixels (width * height * 4) as a PNG file. */
export function encodePng(width: number, height: number, rgba: Uint8Array, level = 4): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error("encodePng: width and height must be positive integers");
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`encodePng: expected ${width * height * 4} RGBA bytes, got ${rgba.length}`);
  }
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const prev = src - stride;
    const dst = y * (stride + 1);
    raw[dst] = 4; // Paeth filter
    if (y === 0) {
      for (let i = 0; i < stride; i++) {
        const a = i >= 4 ? rgba[src + i - 4] : 0;
        raw[dst + 1 + i] = (rgba[src + i] - a) & 0xff;
      }
    } else {
      for (let i = 0; i < stride; i++) {
        const a = i >= 4 ? rgba[src + i - 4] : 0;
        const b = rgba[prev + i];
        const c = i >= 4 ? rgba[prev + i - 4] : 0;
        const p = a + b - c;
        const pa = p > a ? p - a : a - p;
        const pb = p > b ? p - b : b - p;
        const pc = p > c ? p - c : c - p;
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        raw[dst + 1 + i] = (rgba[src + i] - pred) & 0xff;
      }
    }
  }
  const idat = deflateSync(raw, { level });
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace

  const chunks = [
    PNG_SIGNATURE,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", new Uint8Array(idat.buffer, idat.byteOffset, idat.byteLength)),
    makeChunk("IEND", new Uint8Array(0)),
  ];
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}
