// Software preview renderer: z-buffered triangle rasterizer with per-pixel
// GGX PBR shading (Smith visibility, Schlick Fresnel, energy-conserving
// diffuse, analytic studio environment reflections, lighting presets),
// linear-space resolve with ACES tone mapping, supersampling, analytic studio
// ground with soft planar cast shadow, a labelled six-view turnaround sheet,
// and a clean embedded typeface. Zero GPU, zero native deps.

import { deflateSync } from "node:zlib";
import { type Rgb, type Bounds, type CompiledAsset, type Mat4, type ResolvedMaterial, type TextureKind, DEG, type Vec3, applyNormalMatrix, computeBoneWorldMatrices, cross, mat4Multiply, normalize, parseColor, srgbToLinear, texturePattern, transformDirection, transformPoint } from "./core.ts";
import { ensureGeometryUv } from "./geometry.ts";
import { getMapData } from "./maps.ts";
import {
  FONT_ALPHA_B64,
  FONT_ATLAS_WIDTH,
  FONT_CAP_HEIGHT,
  FONT_GLYPHS,
  FONT_SIZE,
  type FontGlyph,
} from "./font-atlas.ts";

export interface RenderedImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

interface RenderPart {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  uvs: Float32Array;
  material: number;
}

interface MapTex {
  size: number;
  levels: Array<{ size: number; data: Float32Array }>;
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
  er: number;
  eg: number;
  eb: number;
  tex: TextureKind | null;
  albedoMap: MapTex | null;
  normalMap: MapTex | null;
  ormMap: MapTex | null;
  mapSize: number;
  normalScale: number;
}

const PI = Math.PI;

const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const mapTexCache = new Map<string, MapTex>();
const bakedTexCache = new WeakMap<Uint8Array, MapTex>();

function buildMapTex(pixels: Uint8Array, channel: "albedo" | "normal" | "orm", size: number): MapTex {
  const baseData = new Float32Array(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    let r = pixels[o] / 255, g = pixels[o + 1] / 255, b = pixels[o + 2] / 255;
    if (channel === "albedo") {
      r = SRGB_TO_LINEAR[pixels[o]];
      g = SRGB_TO_LINEAR[pixels[o + 1]];
      b = SRGB_TO_LINEAR[pixels[o + 2]];
    } else if (channel === "normal") {
      r = r * 2 - 1;
      g = g * 2 - 1;
      b = b * 2 - 1;
    }
    baseData[i * 3] = r;
    baseData[i * 3 + 1] = g;
    baseData[i * 3 + 2] = b;
  }
  const levels: MapTex["levels"] = [{ size, data: baseData }];
  let curSize = size;
  let prev = baseData;
  for (let l = 1; l < 4 && curSize > 16; l++) {
    const ns = curSize >> 1;
    const next = new Float32Array(ns * ns * 3);
    for (let y = 0; y < ns; y++) {
      for (let x = 0; x < ns; x++) {
        const a = (y * 2 * curSize + x * 2) * 3;
        const b = (y * 2 * curSize + x * 2 + 1) * 3;
        const c = ((y * 2 + 1) * curSize + x * 2) * 3;
        const d = ((y * 2 + 1) * curSize + x * 2 + 1) * 3;
        const o = (y * ns + x) * 3;
        next[o] = 0.25 * (prev[a] + prev[b] + prev[c] + prev[d]);
        next[o + 1] = 0.25 * (prev[a + 1] + prev[b + 1] + prev[c + 1] + prev[d + 1]);
        next[o + 2] = 0.25 * (prev[a + 2] + prev[b + 2] + prev[c + 2] + prev[d + 2]);
      }
    }
    levels.push({ size: ns, data: next });
    prev = next;
    curSize = ns;
  }
  return { size, levels };
}

function getMapTex(kind: TextureKind, channel: "albedo" | "normal" | "orm", size: number): MapTex {
  const key = `${kind}:${channel}:${size}`;
  const hit = mapTexCache.get(key);
  if (hit) return hit;
  const tex = buildMapTex(getMapData(kind, channel, size as 256 | 512 | 1024 | 2048), channel, size);
  mapTexCache.set(key, tex);
  return tex;
}

function BakedMapTex(rgba: Uint8Array, channel: "albedo" | "normal" | "orm", size: number): MapTex {
  const hit = bakedTexCache.get(rgba);
  if (hit && hit.size === size) return hit;
  const tex = buildMapTex(rgba, channel, size);
  bakedTexCache.set(rgba, tex);
  return tex;
}

/** Bilinear wrap sample of a map level into out[0..2]. */
function sampleMapTex(tex: MapTex, level: number, u: number, v: number, out: Float32Array): void {
  const lv = tex.levels[level < 0 ? 0 : level >= tex.levels.length ? tex.levels.length - 1 : level];
  const size = lv.size;
  const data = lv.data;
  const fx = u * size - 0.5;
  const fy = v * size - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ax = fx - ix;
  const ay = fy - iy;
  const mask = size - 1;
  const x0 = ix & mask, x1 = (ix + 1) & mask;
  const y0 = iy & mask, y1 = (iy + 1) & mask;
  const i00 = (y0 * size + x0) * 3, i10 = (y0 * size + x1) * 3;
  const i01 = (y1 * size + x0) * 3, i11 = (y1 * size + x1) * 3;
  for (let c = 0; c < 3; c++) {
    const top = data[i00 + c] + (data[i10 + c] - data[i00 + c]) * ax;
    const bot = data[i01 + c] + (data[i11 + c] - data[i01 + c]) * ax;
    out[c] = top + (bot - top) * ay;
  }
}

export interface PreparedScene {
  asset: CompiledAsset;
  parts: RenderPart[];
  materials: RenderMaterial[];
  bounds: Bounds;
  background: Rgb;
}

export type RenderMode = "beauty" | "wireframe" | "normals" | "albedo" | "uv" | "clay";

/** Preview lighting presets: neutral studio, warm golden-hour sun, soft overcast, low-key dramatic. */
export type LightingPreset = "studio" | "sun" | "overcast" | "dramatic";
export const LIGHTING_PRESETS: LightingPreset[] = ["studio", "sun", "overcast", "dramatic"];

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
  /** Light rig for beauty/clay previews (default "studio"). */
  lighting?: LightingPreset;
  /** Exposure multiplier applied before ACES tone mapping (default 1). */
  exposure?: number;
  /** Output alpha 0 where no geometry is hit (for ASCII / cutouts). */
  transparent?: boolean;
  /** Wireframe line width in render pixels (scaled with ssaa when omitted). */
  lineWidth?: number;
  /** Screen-space ambient occlusion for beauty/clay renders (default true). */
  ssao?: boolean;
  /** Fixed world-space camera eye (with `target`): bypasses azimuth/elevation auto-framing. */
  eye?: Vec3;
  /** Fixed world-space look-at point (with `eye`). */
  target?: Vec3;
  /** @internal Render only output rows [y0, y1) (used for parallel tile/band rendering). */
  band?: [number, number];
}

function prepareMaterial(m: ResolvedMaterial): RenderMaterial {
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
    er: e ? e[0] * m.emissiveStrength : 0,
    eg: e ? e[1] * m.emissiveStrength : 0,
    eb: e ? e[2] * m.emissiveStrength : 0,
    tex: m.texture,
    albedoMap: m.baked.albedo ? BakedMapTex(m.baked.albedo, "albedo", m.baked.size) : m.maps.albedo ? getMapTex(m.maps.albedo, "albedo", m.mapSize) : null,
    normalMap: m.baked.normal ? BakedMapTex(m.baked.normal, "normal", m.baked.size) : m.maps.normal ? getMapTex(m.maps.normal, "normal", m.mapSize) : null,
    ormMap: m.baked.orm ? BakedMapTex(m.baked.orm, "orm", m.baked.size) : m.maps.orm ? getMapTex(m.maps.orm, "orm", m.mapSize) : null,
    mapSize: m.baked.albedo || m.baked.normal || m.baked.orm ? m.baked.size : m.mapSize,
    normalScale: m.baked.normal ? 1 : m.maps.normalScale,
  };
}

// Tileable procedural texture mip chain (256, 128, 64, 32), built lazily once
// per texture kind. Bilinear filtering + distance-based mip selection keeps
// textures smooth on curved surfaces and stable in small turnaround tiles.
const TEX_LUT_SIZE = 256;
const TEX_MIP_LEVELS = 4;
const texMipCache = new Map<TextureKind, Float32Array[]>();

function getTextureMips(kind: TextureKind): Float32Array[] {
  let mips = texMipCache.get(kind);
  if (!mips) {
    const base = new Float32Array(TEX_LUT_SIZE * TEX_LUT_SIZE);
    const inv = 1 / TEX_LUT_SIZE;
    for (let y = 0; y < TEX_LUT_SIZE; y++) {
      for (let x = 0; x < TEX_LUT_SIZE; x++) {
        base[y * TEX_LUT_SIZE + x] = texturePattern(kind, (x + 0.5) * inv, (y + 0.5) * inv);
      }
    }
    mips = [base];
    let prev = base;
    let size = TEX_LUT_SIZE;
    for (let l = 1; l < TEX_MIP_LEVELS; l++) {
      const nextSize = size >> 1;
      const next = new Float32Array(nextSize * nextSize);
      for (let y = 0; y < nextSize; y++) {
        const sy = y * 2;
        for (let x = 0; x < nextSize; x++) {
          const sx = x * 2;
          next[y * nextSize + x] =
            0.25 * (prev[sy * size + sx] + prev[sy * size + sx + 1] + prev[(sy + 1) * size + sx] + prev[(sy + 1) * size + sx + 1]);
        }
      }
      mips.push(next);
      prev = next;
      size = nextSize;
    }
    texMipCache.set(kind, mips);
  }
  return mips;
}

/** Bilinear sample of a tileable LUT of size (mask + 1) using bit-wrap indexing. */
function sampleTexLut(lut: Float32Array, shift: number, mask: number, u: number, v: number): number {
  const n = mask + 1;
  const fx = u * n - 0.5;
  const fy = v * n - 0.5;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const ax = fx - ix;
  const ay = fy - iy;
  const mx = ix & mask;
  const my = iy & mask;
  const ix0 = mx;
  const ix1 = (mx + 1) & mask;
  const iy0 = my << shift;
  const iy1 = ((my + 1) & mask) << shift;
  const v00 = lut[iy0 | ix0];
  const v10 = lut[iy0 | ix1];
  const v01 = lut[iy1 | ix0];
  const v11 = lut[iy1 | ix1];
  const top = v00 + (v10 - v00) * ax;
  const bot = v01 + (v11 - v01) * ax;
  return top + (bot - top) * ay;
}

export function prepareScene(asset: CompiledAsset): PreparedScene {
  const rig = asset.rig;
  // Linear-blend skinning matrices in world space: boneWorld(rest/pose) * inverseBind(rest).
  let skinMatrices: Mat4[] | null = null;
  if (rig) {
    const boneWorld = computeBoneWorldMatrices(rig);
    skinMatrices = boneWorld.map((m, i) => mat4Multiply(m, rig.bones[i].inverseBindMatrix));
  }
  // LODs and collision proxies stay in the GLB but never render in previews:
  // any part under a group named "lods"/"lod"/"collision" or named *_lodN / col_*.
  const previewParts = asset.parts.filter((p) => {
    const segs = p.path.split("/");
    for (const seg of segs) if (/^(lods?|collision)$/i.test(seg)) return false;
    return !/(_lod\d+$|^col_)/i.test(p.name);
  });
  const parts: RenderPart[] = previewParts.map((p) => {
    const src = p.geometry;
    const vCount = src.positions.length / 3;
    const positions = new Float32Array(src.positions.length);
    const normals = new Float32Array(src.positions.length);
    if (p.skin && skinMatrices) {
      const skin = p.skin;
      for (let i = 0; i < vCount; i++) {
        const wp = transformPoint(p.worldMatrix, [src.positions[i * 3], src.positions[i * 3 + 1], src.positions[i * 3 + 2]]);
        const wn = applyNormalMatrix(p.normalMatrix, [src.normals[i * 3], src.normals[i * 3 + 1], src.normals[i * 3 + 2]]);
        let px = 0, py = 0, pz = 0;
        let nx = 0, ny = 0, nz = 0;
        for (let k = 0; k < 4; k++) {
          const w = skin.weights[i * 4 + k];
          if (!(w > 0)) continue;
          const joint = skin.joints[i * 4 + k];
          if (joint < 0 || joint >= skinMatrices.length) continue;
          const m = skinMatrices[joint];
          const sp = transformPoint(m, wp);
          px += sp[0] * w;
          py += sp[1] * w;
          pz += sp[2] * w;
          const sn = transformDirection(m, wn);
          nx += sn[0] * w;
          ny += sn[1] * w;
          nz += sn[2] * w;
        }
        positions[i * 3] = px;
        positions[i * 3 + 1] = py;
        positions[i * 3 + 2] = pz;
        const nl = Math.hypot(nx, ny, nz);
        if (nl > 1e-12) {
          normals[i * 3] = nx / nl;
          normals[i * 3 + 1] = ny / nl;
          normals[i * 3 + 2] = nz / nl;
        } else {
          normals[i * 3] = wn[0];
          normals[i * 3 + 1] = wn[1];
          normals[i * 3 + 2] = wn[2];
        }
      }
    } else {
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
    }
    return { positions, normals, indices: src.indices, uvs: ensureGeometryUv(src), material: p.material };
  });
  let bounds = asset.bounds;
  if (rig && Object.keys(rig.pose).length > 0) {
    const min: [number, number, number] = [...asset.bounds.min];
    const max: [number, number, number] = [...asset.bounds.max];
    for (const p of parts) {
      for (let i = 0; i < p.positions.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          const v = p.positions[i + k];
          if (v < min[k]) min[k] = v;
          if (v > max[k]) max[k] = v;
        }
      }
    }
    const size: [number, number, number] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const center: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    bounds = { min, max, size, center };
  }
  return {
    asset,
    parts,
    materials: asset.materials.map(prepareMaterial),
    bounds,
    background: parseColor(asset.background, "background"),
  };
}

// ---------------------------------------------------------------------------
// Tone mapping: ACES RRT+ODT fit (Stephen Hill) -> sRGB display values
// ---------------------------------------------------------------------------

const SRGB_ENC_LUT = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) {
  const c = i / 4096;
  SRGB_ENC_LUT[i] = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function encodeSrgbUnit(x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const f = x * 4096;
  const i = f | 0;
  return SRGB_ENC_LUT[i] + (SRGB_ENC_LUT[i + 1] - SRGB_ENC_LUT[i]) * (f - i);
}

function acesRrtOdt(v: number): number {
  const a = v * (v + 0.0245786) - 0.000090537;
  const b = v * (0.983729 * v + 0.432951) + 0.238081;
  return a / b;
}

const toneOut = new Float32Array(3);

/** Linear HDR RGB -> display-space sRGB [0,1] via exposure + ACES fit. */
function toneMapLinear(r: number, g: number, b: number, exposure: number, out: Float32Array): void {
  r = r > 0 ? r * exposure : 0;
  g = g > 0 ? g * exposure : 0;
  b = b > 0 ? b * exposure : 0;
  // Input matrix: sRGB linear -> ACES AP1.
  const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const ig = 0.076 * r + 0.90834 * g + 0.01566 * b;
  const ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const fr = acesRrtOdt(ir), fg = acesRrtOdt(ig), fb = acesRrtOdt(ib);
  // Output matrix: ACES AP1 -> sRGB linear.
  const or = 1.60475 * fr - 0.53108 * fg - 0.07367 * fb;
  const og = -0.10208 * fr + 1.10813 * fg - 0.00605 * fb;
  const ob = -0.00327 * fr - 0.07276 * fg + 1.07602 * fb;
  out[0] = encodeSrgbUnit(or);
  out[1] = encodeSrgbUnit(og);
  out[2] = encodeSrgbUnit(ob);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Lighting presets (camera-relative rigs)
// ---------------------------------------------------------------------------

interface RigLight {
  /** Direction in camera basis (right, up, forward). */
  dir: [number, number, number];
  /** Linear light colour * intensity. */
  color: [number, number, number];
}

interface LightingRigDef {
  key: RigLight;
  fill: RigLight;
  rim: RigLight;
  /** Hemisphere diffuse ambient (linear). */
  sky: [number, number, number];
  ground: [number, number, number];
  /** Analytic environment dome for reflections (linear). */
  envSky: [number, number, number];
  envHorizon: [number, number, number];
  envGround: [number, number, number];
  /** Strength of the key/fill/rim softbox panels in the environment. */
  envKey: number;
  envFill: number;
  envRim: number;
  exposure: number;
  /** Planar shadow blur scale (1 = studio). */
  shadowSoft: number;
}

const LIGHTING_RIGS: Record<LightingPreset, LightingRigDef> = {
  studio: {
    key: { dir: [-0.5, 0.86, -0.58], color: [2.3, 2.17, 1.97] },
    fill: { dir: [0.82, 0.22, -0.34], color: [0.34, 0.42, 0.57] },
    rim: { dir: [-0.26, 0.5, 0.86], color: [0.96, 1.19, 1.45] },
    sky: [0.145, 0.19, 0.26],
    ground: [0.11, 0.085, 0.065],
    envSky: [0.34, 0.42, 0.56],
    envHorizon: [0.52, 0.48, 0.43],
    envGround: [0.12, 0.1, 0.08],
    envKey: 0.42,
    envFill: 0.5,
    envRim: 0.45,
    exposure: 1,
    shadowSoft: 1,
  },
  sun: {
    key: { dir: [-0.68, 0.62, -0.42], color: [3.2, 2.5, 1.75] },
    fill: { dir: [0.78, 0.3, -0.5], color: [0.36, 0.5, 0.74] },
    rim: { dir: [0.36, 0.4, 0.86], color: [1.35, 0.82, 0.46] },
    sky: [0.16, 0.19, 0.27],
    ground: [0.15, 0.1, 0.065],
    envSky: [0.36, 0.46, 0.64],
    envHorizon: [0.78, 0.55, 0.34],
    envGround: [0.16, 0.11, 0.075],
    envKey: 0.45,
    envFill: 0.45,
    envRim: 0.4,
    exposure: 0.92,
    shadowSoft: 1.15,
  },
  overcast: {
    key: { dir: [-0.28, 0.9, -0.32], color: [1.75, 1.82, 1.9] },
    fill: { dir: [0.6, 0.45, -0.5], color: [0.68, 0.75, 0.84] },
    rim: { dir: [-0.5, 0.45, 0.75], color: [0.58, 0.64, 0.72] },
    sky: [0.23, 0.26, 0.31],
    ground: [0.16, 0.155, 0.15],
    envSky: [0.55, 0.6, 0.68],
    envHorizon: [0.5, 0.52, 0.55],
    envGround: [0.17, 0.16, 0.15],
    envKey: 0.25,
    envFill: 0.3,
    envRim: 0.25,
    exposure: 0.98,
    shadowSoft: 1.7,
  },
  dramatic: {
    key: { dir: [-0.78, 0.5, -0.38], color: [3.5, 3.0, 2.35] },
    fill: { dir: [0.85, 0.15, -0.2], color: [0.1, 0.16, 0.3] },
    rim: { dir: [0.3, 0.42, 0.85], color: [0.95, 1.65, 2.4] },
    sky: [0.065, 0.085, 0.13],
    ground: [0.045, 0.038, 0.032],
    envSky: [0.2, 0.28, 0.42],
    envHorizon: [0.3, 0.26, 0.24],
    envGround: [0.06, 0.05, 0.045],
    envKey: 0.42,
    envFill: 0.3,
    envRim: 0.5,
    exposure: 1,
    shadowSoft: 0.85,
  },
};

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

/** Fixed camera from eye + target (no auto-framing); fov is the vertical FOV in degrees. */
function makeFixedCamera(eye: Vec3, target: Vec3, fovDeg: number, aspect: number): Camera {
  const forward = normalize([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  const rawRight = cross(forward, [0, 1, 0]);
  const right: Vec3 = Math.hypot(rawRight[0], rawRight[1], rawRight[2]) < 1e-6 ? [1, 0, 0] : normalize(rawRight);
  const up = normalize(cross(right, forward));
  const tanHalf = Math.tan((Math.max(1, Math.min(179, fovDeg)) * DEG) / 2);
  return {
    eye: [eye[0], eye[1], eye[2]],
    center: [target[0], target[1], target[2]],
    forward,
    right,
    up,
    tanHalf,
    aspect,
  };
}

// ---------------------------------------------------------------------------
// Planar cast shadow (rendered at reduced resolution, then bilinearly sampled)
// ---------------------------------------------------------------------------

export interface ShadowMap {
  data: Float32Array;
  w: number;
  h: number;
}

function boxBlurH(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number): void {
  if (radius <= 0) {
    dst.set(src);
    return;
  }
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

// Row-major sliding-window vertical blur: keeps a per-column accumulator so
// every source/destination access is contiguous (cache-friendly).
function boxBlurV(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number): void {
  if (radius <= 0) {
    dst.set(src);
    return;
  }
  const inv = 1 / (radius * 2 + 1);
  const acc = new Float32Array(w);
  for (let i = -radius; i <= radius; i++) {
    const yi = i < 0 ? 0 : i >= h ? h - 1 : i;
    const off = yi * w;
    for (let x = 0; x < w; x++) acc[x] += src[off + x];
  }
  for (let y = 0; y < h; y++) {
    const outOff = y * w;
    for (let x = 0; x < w; x++) dst[outOff + x] = acc[x] * inv;
    const addY = y + radius + 1 < h ? y + radius + 1 : h - 1;
    const subY = y - radius > 0 ? y - radius : 0;
    const addOff = addY * w;
    const subOff = subY * w;
    for (let x = 0; x < w; x++) acc[x] += src[addOff + x] - src[subOff + x];
  }
}

function buildShadowBuffer(
  prepared: PreparedScene,
  camera: Camera,
  w: number,
  h: number,
  lightDir: Vec3,
  groundY: number,
  softness = 1,
): ShadowMap {
  // Soft shadows are low-frequency, so rasterize/blur at reduced resolution
  // (4x fewer pixels on each axis for large frames) and bilinear-upsample later.
  const div = w >= 800 ? 4 : w >= 320 ? 2 : 1;
  const sw = Math.max(1, Math.ceil(w / div));
  const sh = Math.max(1, Math.ceil(h / div));
  const buf = new Float32Array(sw * sh);
  const [ex, ey, ez] = camera.eye;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const [fx, fy, fz] = camera.forward;
  const projX = sw * 0.5 / (camera.tanHalf * camera.aspect);
  const projY = sh * 0.5 / camera.tanHalf;
  const lx = lightDir[0], ly = lightDir[1], lz = lightDir[2];
  if (ly < 1e-3) return { data: buf, w: sw, h: sh };
  const hw = sw * 0.5, hh = sh * 0.5;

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
      if (maxX >= sw) maxX = sw - 1;
      if (maxY >= sh) maxY = sh - 1;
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
        const off = y * sw;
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
  // Two-scale separable blur: a tight core anchors the object to the floor
  // (contact shadow) and a wide halo gives a soft studio penumbra.
  const rTight = Math.max(0, Math.round((w * 0.0022 * softness) / div));
  const rWide = Math.max(1, Math.round((w * 0.0105 * softness) / div));
  const tmp = new Float32Array(sw * sh);
  const tight = new Float32Array(sw * sh);
  boxBlurH(buf, tmp, sw, sh, rTight);
  boxBlurV(tmp, tight, sw, sh, rTight);
  const wide = new Float32Array(sw * sh);
  boxBlurH(buf, tmp, sw, sh, rWide);
  boxBlurV(tmp, wide, sw, sh, rWide);
  for (let i = 0; i < buf.length; i++) {
    const v = tight[i] * 0.62 + wide[i] * 0.58;
    buf[i] = v > 1 ? 1 : v;
  }
  return { data: buf, w: sw, h: sh };
}

// ---------------------------------------------------------------------------
// Backdrop (display-space sRGB, 0..1) with analytic ground + contact shadow.
// Writes only output rows [bandY0, bandY1) into a compact local buffer.
// ---------------------------------------------------------------------------

function buildBackdrop(
  prepared: PreparedScene,
  camera: Camera,
  w: number,
  h: number,
  groundY: number,
  shadow: ShadowMap | null,
  out: Float32Array,
  allowGround = true,
  bandY0 = 0,
  bandY1 = h,
): void {
  const bg = prepared.background;
  // Clean cyclorama studio: gentle vertical gradient, a soft overhead light
  // pool (dark backdrops only), vignette, and a softly lit floor pool.
  const topR = Math.min(1, bg[0] + 0.02), topG = Math.min(1, bg[1] + 0.025), topB = Math.min(1, bg[2] + 0.035);
  const botR = bg[0] * 0.58, botG = bg[1] * 0.60, botB = bg[2] * 0.66;
  const lum = bg[0] * 0.3 + bg[1] * 0.5 + bg[2] * 0.2;
  const poolAmt = Math.max(0, 1 - lum * 4.2);
  const flR = Math.min(1, bg[0] * 1.02 + 0.035);
  const flG = Math.min(1, bg[1] * 1.02 + 0.042);
  const flB = Math.min(1, bg[2] * 1.0 + 0.052);
  const shadowR = bg[0] * 0.14 + 0.004, shadowG = bg[1] * 0.15 + 0.005, shadowB = bg[2] * 0.18 + 0.007;

  const size = prepared.bounds.size;
  const centerX = prepared.bounds.center[0];
  const centerZ = prepared.bounds.center[2];
  const groundRadius = Math.max(0.5, Math.hypot(size[0], size[2]) * 0.78 + 0.25);
  const invGroundRadius = 1 / groundRadius;
  const groundOn = allowGround && camera.eye[1] > groundY + 1e-3;

  const [ex, ey, ez] = camera.eye;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const [fx, fy, fz] = camera.forward;
  const aspect = camera.aspect;
  const tanHalf = camera.tanHalf;
  const invW = 1 / w, invH = 1 / h;

  // Per-column ray bases and gradient terms (hoisted out of the pixel loop).
  const colGlow = new Float32Array(w);
  const colVigX = new Float32Array(w);
  const colRayX = new Float32Array(w);
  const colRayY = new Float32Array(w);
  const colRayZ = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const nx = (x + 0.5) * invW;
    const n2 = nx * 2 - 1;
    const gx = (nx - 0.5) * aspect * 0.85;
    colGlow[x] = Math.exp(-gx * gx * 2.0);
    colVigX[x] = n2 * n2 * 0.82;
    const ndcX = n2 * tanHalf * aspect;
    colRayX[x] = fx + rx * ndcX;
    colRayY[x] = fy + ry * ndcX;
    colRayZ[x] = fz + rz * ndcX;
  }

  // Per-column / per-row bilinear shadow taps.
  let shW = 0, shH = 0;
  let shCol0: Int32Array | null = null, shCol1: Int32Array | null = null, shColA: Float32Array | null = null;
  if (shadow) {
    const sd = shadow.data;
    shW = shadow.w;
    shH = shadow.h;
    shCol0 = new Int32Array(w);
    shCol1 = new Int32Array(w);
    shColA = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const sxp = ((x + 0.5) * invW) * shW - 0.5;
      const ix = Math.floor(sxp);
      const ax = sxp - ix;
      shColA[x] = ax;
      shCol0[x] = ix < 0 ? 0 : ix >= shW ? shW - 1 : ix;
      shCol1[x] = ix + 1 < 0 ? 0 : ix + 1 >= shW ? shW - 1 : ix + 1;
    }
    void sd;
  }
  const shadowData = shadow ? shadow.data : null;
  const invGroundDy = groundOn ? (groundY - ey) : 0;

  for (let y = bandY0; y < bandY1; y++) {
    const ny = (y + 0.5) * invH;
    const ndcY = (1 - ny * 2) * tanHalf;
    const gy = ny - 0.40;
    const glowY = Math.exp(-gy * gy * 2.0);
    const vy = ny * 2 - 1;
    const vy2 = vy * vy;
    const tGrad = ny * ny * (3 - 2 * ny);
    const baseR = topR + (botR - topR) * tGrad;
    const baseG = topG + (botG - topG) * tGrad;
    const baseB = topB + (botB - topB) * tGrad;
    const rowPool = glowY * poolAmt;
    const uxN = ux * ndcY, uyN = uy * ndcY, uzN = uz * ndcY;
    const dyAdd = ry * 0; // (kept for clarity; ndcX is folded into colRayY)
    void dyAdd;

    let shRowOff0 = 0, shRowOff1 = 0, shRowA = 0;
    if (shadowData) {
      const syp = ((y + 0.5) * invH) * shH - 0.5;
      const iy = Math.floor(syp);
      shRowA = syp - iy;
      const iy0 = iy < 0 ? 0 : iy >= shH ? shH - 1 : iy;
      const iy1 = iy + 1 < 0 ? 0 : iy + 1 >= shH ? shH - 1 : iy + 1;
      shRowOff0 = iy0 * shW;
      shRowOff1 = iy1 * shW;
    }
    const outRow = (y - bandY0) * w * 3;
    for (let x = 0; x < w; x++) {
      const vigT = Math.sqrt(colVigX[x] + vy2);
      const vig = vigT <= 0.45 ? 1 : vigT >= 1.5 ? 0.72 : 1 - 0.28 * smoothstep(0.45, 1.5, vigT);
      const pool = colGlow[x] * rowPool * vig;
      let cr = baseR * vig + 0.070 * pool;
      let cg = baseG * vig + 0.082 * pool;
      let cb = baseB * vig + 0.100 * pool;

      if (groundOn) {
        const dy = colRayY[x] + uyN;
        if (dy < -1e-6) {
          const tt = invGroundDy / dy;
          if (tt > 0) {
            const hx = ex + (colRayX[x] + uxN) * tt;
            const hz = ez + (colRayZ[x] + uzN) * tt;
            const ddx = hx - centerX, ddz = hz - centerZ;
            const radial = Math.sqrt(ddx * ddx + ddz * ddz) * invGroundRadius;
            if (radial < 1.0) {
              const fade = radial <= 0.34 ? 1 : 1 - smoothstep(0.34, 1.0, radial);
              if (fade > 0.001) {
                const k = fade * 0.92;
                const near = 1 - radial;
                cr += (flR + 0.035 * near - cr) * k;
                cg += (flG + 0.038 * near - cg) * k;
                cb += (flB + 0.042 * near - cb) * k;
                if (shadowData) {
                  const c0 = shCol0![x], c1 = shCol1![x], ax = shColA![x], ay = shRowA;
                  const o00 = shRowOff0 + c0, o10 = shRowOff0 + c1;
                  const o01 = shRowOff1 + c0, o11 = shRowOff1 + c1;
                  const topS = shadowData[o00] + (shadowData[o10] - shadowData[o00]) * ax;
                  const botS = shadowData[o01] + (shadowData[o11] - shadowData[o01]) * ax;
                  const sh = topS + (botS - topS) * ay;
                  if (sh > 0.002) {
                    const sk = (sh > 1 ? 1 : sh) * 0.84 * fade;
                    cr += (shadowR - cr) * sk;
                    cg += (shadowG - cg) * sk;
                    cb += (shadowB - cb) * sk;
                  }
                }
              }
            }
          }
        }
      }
      const o = outRow + x * 3;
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
  const lineWidth = opts.lineWidth ?? Math.max(0.8, ssaa * 0.55);
  const RW = W * ssaa, RH = H * ssaa;
  // Optional row band: output rows [bandY0, bandY1). A halo of extra rows is
  // rasterized above and below so SSAO samples never see holes at band seams.
  const bandY0 = opts.band ? Math.max(0, Math.min(H, Math.floor(opts.band[0]))) : 0;
  const bandY1 = opts.band ? Math.max(bandY0, Math.min(H, Math.ceil(opts.band[1]))) : H;
  const outH = Math.max(1, bandY1 - bandY0);
  const baseRadius = Math.max(2.5, Math.min(10, W * 0.0075));
  const aoStep = ssaoOn ? (W * H >= 180000 ? 2 : 1) : 0;
  const haloOut = ssaoOn ? Math.ceil(baseRadius) + aoStep + 2 : 0;
  const renderY0 = Math.max(0, bandY0 - haloOut);
  const renderY1 = Math.min(H, bandY1 + haloOut);
  const rBandY0 = renderY0 * ssaa;
  const rBandY1 = renderY1 * ssaa - 1;
  const RHb = rBandY1 - rBandY0 + 1;
  const fov = opts.fov ?? 30;
  const fill = opts.fill ?? 0.84;
  const camera =
    opts.eye && opts.target
      ? makeFixedCamera(opts.eye, opts.target, fov, W / H)
      : makeCamera(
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

  // Lighting preset: camera-relative three-point rig + analytic environment dome.
  const presetName = (opts.lighting ?? "studio") as LightingPreset;
  const rig = LIGHTING_RIGS[presetName];
  if (!rig) throw new Error(`unknown lighting preset "${String(presetName)}" (allowed: ${LIGHTING_PRESETS.join(", ")})`);
  if (opts.exposure !== undefined && (!Number.isFinite(opts.exposure) || opts.exposure <= 0)) {
    throw new Error(`exposure must be a positive finite number, got ${String(opts.exposure)}`);
  }
  const exposure = rig.exposure * (opts.exposure ?? 1);
  const [fx, fy, fz] = camera.forward;
  const [rx, ry, rz] = camera.right;
  const [ux, uy, uz] = camera.up;
  const lightDir = (a: number, b: number, c: number): Vec3 =>
    normalize([rx * a + ux * b + fx * c, ry * a + uy * b + fy * c, rz * a + uz * b + fz * c]);
  const keyDir = lightDir(rig.key.dir[0], rig.key.dir[1], rig.key.dir[2]);
  const fillDir = lightDir(rig.fill.dir[0], rig.fill.dir[1], rig.fill.dir[2]);
  const rimDir = lightDir(rig.rim.dir[0], rig.rim.dir[1], rig.rim.dir[2]);
  const kDx = keyDir[0], kDy = keyDir[1], kDz = keyDir[2];
  const fDx = fillDir[0], fDy = fillDir[1], fDz = fillDir[2];
  const rDx = rimDir[0], rDy = rimDir[1], rDz = rimDir[2];
  const keyR = rig.key.color[0], keyG = rig.key.color[1], keyB = rig.key.color[2];
  const fillR = rig.fill.color[0], fillG = rig.fill.color[1], fillB = rig.fill.color[2];
  const rimR = rig.rim.color[0], rimG = rig.rim.color[1], rimB = rig.rim.color[2];
  const lDX = [kDx, fDx, rDx], lDY = [kDy, fDy, rDy], lDZ = [kDz, fDz, rDz];
  const lCR = [keyR, fillR, rimR], lCG = [keyG, fillG, rimG], lCB = [keyB, fillB, rimB];

  // Backdrop + shadow.
  const shadowOn = mode === "beauty" && opts.ground !== false && opts.shadow !== false && kDy > 0.08;
  const shadow = shadowOn ? buildShadowBuffer(prepared, camera, W, H, keyDir, groundY, rig.shadowSoft) : null;
  const bgBuf = new Float32Array(W * outH * 3);
  buildBackdrop(prepared, camera, W, H, groundY, shadow, bgBuf, mode === "beauty" || mode === "clay", bandY0, bandY1);

  const color = new Float32Array(RW * RHb * 3);
  const depth = new Float32Array(RW * RHb).fill(Infinity);

  const [ex, ey, ez] = camera.eye;
  const projX = RW * 0.5 / (camera.tanHalf * camera.aspect);
  const projY = RH * 0.5 / camera.tanHalf;
  const halfW = RW * 0.5, halfH = RH * 0.5;
  const near = 0.05;

  // Hemisphere ambient + analytic environment dome colours.
  const skyR = rig.sky[0], skyG = rig.sky[1], skyB = rig.sky[2];
  const grR = rig.ground[0], grG = rig.ground[1], grB = rig.ground[2];
  const envSkyR = rig.envSky[0], envSkyG = rig.envSky[1], envSkyB = rig.envSky[2];
  const envHorR = rig.envHorizon[0], envHorG = rig.envHorizon[1], envHorB = rig.envHorizon[2];
  const envGrR = rig.envGround[0], envGrG = rig.envGround[1], envGrB = rig.envGround[2];
  const panelKR = keyR * rig.envKey, panelKG = keyG * rig.envKey, panelKB = keyB * rig.envKey;
  const panelFR = fillR * rig.envFill, panelFG = fillG * rig.envFill, panelFB = fillB * rig.envFill;
  const panelRR = rimR * rig.envRim, panelRG = rimG * rig.envRim, panelRB = rimB * rig.envRim;
  const worldPerRenderPx = (camera.tanHalf * 2) / RH;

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
    const mr = clay ? 0.56 : mat.r, mg = clay ? 0.58 : mat.g, mb = clay ? 0.61 : mat.b;
    const mMetal = clay ? 0 : mat.metal;
    const mRough = clay ? 0.52 : mat.rough;
    const er = clay ? 0 : mat.er, eg = clay ? 0 : mat.eg, eb = clay ? 0 : mat.eb;
    const doubleSided = mat.doubleSided;
    const legacyMips = mat.tex !== null && (mode === "beauty" || mode === "albedo") ? getTextureMips(mat.tex) : null;
    const albedoTex = mode === "beauty" || mode === "albedo" ? mat.albedoMap : null;
    const normalTex = mode === "beauty" ? mat.normalMap : null;
    const ormTex = mode === "beauty" ? mat.ormMap : null;
    const UV = part.uvs;
    const hasUv = UV.length >= vCount * 2;
    const mapSample = new Float32Array(3);
    const normalSample = new Float32Array(3);
    const ormSample = new Float32Array(3);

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
      if (minY < rBandY0) minY = rBandY0;
      if (maxX >= RW) maxX = RW - 1;
      if (maxY > rBandY1) maxY = rBandY1;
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

      // Triangle UVs + tangent frame (for normal-mapped materials).
      const uv0u = hasUv ? UV[i0 * 2] : 0, uv0v = hasUv ? UV[i0 * 2 + 1] : 0;
      const uv1u = hasUv ? UV[i1 * 2] : 0, uv1v = hasUv ? UV[i1 * 2 + 1] : 0;
      const uv2u = hasUv ? UV[i2 * 2] : 0, uv2v = hasUv ? UV[i2 * 2 + 1] : 0;
      let triTx = 1, triTy = 0, triTz = 0, triSign = 1, triHasTan = false;
      let mipScale = 0;
      if (hasUv && (albedoTex || normalTex || ormTex)) {
        const e1x = wx1 - wx0, e1y = wy1 - wy0, e1z = wz1 - wz0;
        const e2x = wx2 - wx0, e2y = wy2 - wy0, e2z = wz2 - wz0;
        const du1 = uv1u - uv0u, dv1 = uv1v - uv0v;
        const du2 = uv2u - uv0u, dv2 = uv2v - uv0v;
        const det = du1 * dv2 - du2 * dv1;
        if (albedoTex || ormTex) {
          const fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
          const wArea = Math.hypot(fx, fy, fz) * 0.5;
          const uvArea = Math.abs(det) * 0.5;
          if (wArea > 1e-12 && uvArea > 1e-12) {
            const worldPerUv = Math.sqrt(wArea / uvArea);
            mipScale = (mat.mapSize * worldPerRenderPx) / worldPerUv;
          }
        }
        if (normalTex && Math.abs(det) > 1e-12) {
          const inv = 1 / det;
          let tx = (e1x * dv2 - e2x * dv1) * inv;
          let ty = (e1y * dv2 - e2y * dv1) * inv;
          let tz = (e1z * dv2 - e2z * dv1) * inv;
          let bx = (e2x * du1 - e1x * du2) * inv;
          let by = (e2y * du1 - e1y * du2) * inv;
          let bz = (e2z * du1 - e1z * du2) * inv;
          const tl = Math.hypot(tx, ty, tz);
          const bl = Math.hypot(bx, by, bz);
          if (tl > 1e-12 && bl > 1e-12) {
            triTx = tx / tl; triTy = ty / tl; triTz = tz / tl;
            bx /= bl; by /= bl; bz /= bl;
            const fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
            const cx0 = fny * triTz - fnz * triTy, cy0 = fnz * triTx - fnx * triTz, cz0 = fnx * triTy - fny * triTx;
            // B = cross(N, T) * sign points toward -v (OpenGL +Y-up green).
            triSign = cx0 * bx + cy0 * by + cz0 * bz < 0 ? 1 : -1;
            triHasTan = true;
          }
        }
      }

      for (let y = minY; y <= maxY; y++) {
        let e0 = row0, e1 = row1, e2 = row2;
        const rowIdx = (y - rBandY0) * RW;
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
              let ndv = Math.max(0, nx * vx + ny * vy + nz * vz);
              const uvU = hasUv ? w0 * uv0u + w1 * uv1u + w2 * uv2u : 0;
              const uvV = hasUv ? w0 * uv0v + w1 * uv1v + w2 * uv2v : 0;

              // Authored-UV texture sampling (albedo / normal / ORM maps, or legacy pattern).
              let facR = 1, facG = 1, facB = 1;
              let aoP = 1, roughP = mat.rough, metalP = mat.metal;
              if (albedoTex !== null) {
                const lvl = zf * mipScale < 1.5 ? 0 : zf * mipScale < 3 ? 1 : zf * mipScale < 6 ? 2 : 3;
                sampleMapTex(albedoTex, lvl, uvU, uvV, mapSample);
                facR = mapSample[0]; facG = mapSample[1]; facB = mapSample[2];
              } else if (legacyMips !== null) {
                const mipRatio = zf * worldPerRenderPx * 128;
                const mip = mipRatio < 1.6 ? 0 : mipRatio < 3.2 ? 1 : mipRatio < 6.4 ? 2 : 3;
                const pat = sampleTexLut(legacyMips[mip], 8 - mip, (TEX_LUT_SIZE >> mip) - 1, uvU, uvV);
                facR = pat; facG = pat; facB = pat;
              }
              if (ormTex !== null) {
                const lvl = zf * mipScale < 1.5 ? 0 : zf * mipScale < 3 ? 1 : zf * mipScale < 6 ? 2 : 3;
                sampleMapTex(ormTex, lvl, uvU, uvV, ormSample);
                aoP = Math.max(0.2, Math.min(1, ormSample[0]));
                roughP = Math.max(0.04, Math.min(1, ormSample[1]));
                metalP = Math.max(0, Math.min(1, ormSample[2]));
              }
              if (normalTex !== null && triHasTan) {
                const lvl = zf * mipScale < 1.5 ? 0 : zf * mipScale < 3 ? 1 : zf * mipScale < 6 ? 2 : 3;
                sampleMapTex(normalTex, lvl, uvU, uvV, normalSample);
                let ntx = normalSample[0] * mat.normalScale;
                let nty = normalSample[1] * mat.normalScale;
                let ntz = normalSample[2];
                // Tangent perpendicular to the interpolated normal + handed bitangent.
                const ndt = nx * triTx + ny * triTy + nz * triTz;
                let tx = triTx - nx * ndt, ty = triTy - ny * ndt, tz = triTz - nz * ndt;
                const tl = Math.hypot(tx, ty, tz);
                if (tl > 1e-6) {
                  tx /= tl; ty /= tl; tz /= tl;
                  // B = cross(N, T) * sign
                  const bx = (ny * tz - nz * ty) * triSign;
                  const by = (nz * tx - nx * tz) * triSign;
                  const bz = (nx * ty - ny * tx) * triSign;
                  const px = tx * ntx + bx * nty + nx * ntz;
                  const py = ty * ntx + by * nty + ny * ntz;
                  const pz = tz * ntx + bz * nty + nz * ntz;
                  const pl = Math.hypot(px, py, pz);
                  if (pl > 1e-9) {
                    nx = px / pl; ny = py / pl; nz = pz / pl;
                    if (doubleSided && nx * vx + ny * vy + nz * vz < 0) { nx = -nx; ny = -ny; nz = -nz; }
                    ndv = Math.max(0, nx * vx + ny * vy + nz * vz);
                  }
                }
              }

              let outR: number, outG: number, outB: number;
              if (mode === "normals") {
                outR = nx * 0.5 + 0.5;
                outG = ny * 0.5 + 0.5;
                outB = nz * 0.5 + 0.5;
              } else if (mode === "albedo") {
                // Albedo with a gentle studio light so the shape reads at a glance.
                const shade = 0.66 + 0.34 * Math.max(0, nx * kDx + ny * kDy + nz * kDz) + 0.06 * (0.5 + 0.5 * ny);
                outR = mat.sr * facR * shade;
                outG = mat.sg * facG * shade;
                outB = mat.sb * facB * shade;
              } else if (mode === "uv") {
                // Authored UV checker (1 UV unit = 1 m, 0.5 m squares).
                const u = hasUv ? uvU : wx * 0.5;
                const v = hasUv ? uvV : wy * 0.5;
                const cu = Math.floor(u * 2), cv = Math.floor(v * 2);
                const chk = ((cu + cv) & 1) === 0;
                let cr = chk ? 0.88 : 0.25, cg = chk ? 0.85 : 0.31, cb = chk ? 0.77 : 0.43;
                const fu = u * 2 - cu, fv = v * 2 - cv;
                if (fu < 0.04 || fv < 0.04) { cr = 0.98; cg = 0.95; cb = 0.84; }
                const shade = 0.62 + 0.38 * Math.max(0, nx * kDx + ny * kDy + nz * kDz);
                outR = cr * shade;
                outG = cg * shade;
                outB = cb * shade;
              } else if (mode === "wireframe") {
                const edge = Math.min(b0 * h0, b1 * h1, b2 * h2);
                const ndlW = Math.max(0, nx * kDx + ny * kDy + nz * kDz);
                if (edge < lineWidth) {
                  // Amber edges over a cool, restrained surface so topology reads clearly.
                  outR = 0.97;
                  outG = 0.82;
                  outB = 0.44;
                } else {
                  const shade = 0.24 + 0.56 * ndlW + 0.2 * (0.5 + 0.5 * ny);
                  outR = (0.25 + mat.sr * 0.24) * shade;
                  outG = (0.29 + mat.sg * 0.24) * shade;
                  outB = (0.36 + mat.sb * 0.24) * shade;
                }
              } else {
                // ---- PBR beauty / clay shading (linear HDR light) ----
                const ar = mr * facR, ag = mg * facG, ab = mb * facB;
                const dMetal = ormTex !== null ? metalP : mMetal;
                const dRough = Math.max(0.045, Math.min(1, ormTex !== null ? roughP : mRough));
                const dF0r = 0.04 + (ar - 0.04) * dMetal;
                const dF0g = 0.04 + (ag - 0.04) * dMetal;
                const dF0b = 0.04 + (ab - 0.04) * dMetal;
                // GGX alpha = roughness^2, a2 = alpha^2 = roughness^4.
                const a2 = dRough * dRough * dRough * dRough;

                // Hemisphere diffuse ambient (metals have no diffuse lobe).
                const hemi = 0.5 + 0.5 * ny;
                const g0 = 1 - hemi;
                const dDiff = (1 - dMetal) * aoP;
                outR = ar * dDiff * (skyR * hemi + grR * g0) + er;
                outG = ag * dDiff * (skyG * hemi + grG * g0) + eg;
                outB = ab * dDiff * (skyB * hemi + grB * g0) + eb;

                // Key / fill / rim: GGX specular (Smith height-correlated visibility,
                // Schlick Fresnel) + energy-conserving Lambert diffuse.
                for (let li = 0; li < 3; li++) {
                  const Lx = lDX[li], Ly = lDY[li], Lz = lDZ[li];
                  const ndl = nx * Lx + ny * Ly + nz * Lz;
                  if (ndl <= 0) continue;
                  let hx = Lx + vx, hy = Ly + vy, hz = Lz + vz;
                  const hl = 1 / Math.sqrt(hx * hx + hy * hy + hz * hz);
                  hx *= hl; hy *= hl; hz *= hl;
                  const ndh = nx * hx + ny * hy + nz * hz;
                  if (ndh <= 0) continue;
                  const vdh = vx * hx + vy * hy + vz * hz;
                  const omh = 1 - (vdh > 0 ? vdh : 0);
                  const omh2 = omh * omh;
                  const omh5 = omh2 * omh2 * omh;
                  const Fr = dF0r + (1 - dF0r) * omh5;
                  const Fg = dF0g + (1 - dF0g) * omh5;
                  const Fb = dF0b + (1 - dF0b) * omh5;
                  const lR = lCR[li], lG = lCG[li], lB = lCB[li];
                  const kD = (1 - dMetal) * ndl;
                  outR += ar * (1 - Fr) * kD * lR;
                  outG += ag * (1 - Fg) * kD * lG;
                  outB += ab * (1 - Fb) * kD * lB;
                  const dd = ndh * ndh * (a2 - 1) + 1;
                  const D = a2 / (PI * dd * dd);
                  const gv = ndl * Math.sqrt(ndv * ndv * (1 - a2) + a2);
                  const gl = ndv * Math.sqrt(ndl * ndl * (1 - a2) + a2);
                  const V = 0.5 / (gv + gl);
                  // f_spec * NdotL = D * V * F * NdotL; PI keeps our light units.
                  const sk = PI * D * V * ndl;
                  outR += Fr * lR * sk;
                  outG += Fg * lG * sk;
                  outB += Fb * lB * sk;
                }

                // Analytic studio environment reflection: sky/horizon/floor gradient
                // plus roughness-widened softbox panels at the key/fill/rim directions.
                const rfx = 2 * ndv * nx - vx;
                const rfy = 2 * ndv * ny - vy;
                const rfz = 2 * ndv * nz - vz;
                const upT = smoothstep(-0.25, 0.85, rfy);
                const hb = Math.exp(-rfy * rfy * 5) * 0.6;
                let envR = envGrR + (envSkyR - envGrR) * upT;
                let envG = envGrG + (envSkyG - envGrG) * upT;
                let envB = envGrB + (envSkyB - envGrB) * upT;
                envR += (envHorR - envR) * hb;
                envG += (envHorG - envG) * hb;
                envB += (envHorB - envB) * hb;
                const innerR = 1 - dRough;
                const pExp = 2 + innerR * innerR * 140;
                let dk = rfx * kDx + rfy * kDy + rfz * kDz;
                if (dk > 0) {
                  const w = Math.pow(dk, pExp);
                  envR += panelKR * w; envG += panelKG * w; envB += panelKB * w;
                }
                dk = rfx * fDx + rfy * fDy + rfz * fDz;
                if (dk > 0) {
                  const w = Math.pow(dk, pExp * 0.8);
                  envR += panelFR * w; envG += panelFG * w; envB += panelFB * w;
                }
                dk = rfx * rDx + rfy * rDy + rfz * rDz;
                if (dk > 0) {
                  const w = Math.pow(dk, pExp * 0.85);
                  envR += panelRR * w; envG += panelRG * w; envB += panelRB * w;
                }
                const omv = 1 - ndv;
                const omv2 = omv * omv;
                const omv5 = omv2 * omv2 * omv;
                const roughCap = 1 - dRough;
                const feR = dF0r + (Math.max(roughCap, dF0r) - dF0r) * omv5;
                const feG = dF0g + (Math.max(roughCap, dF0g) - dF0g) * omv5;
                const feB = dF0b + (Math.max(roughCap, dF0b) - dF0b) * omv5;
                const envOcc = aoP * (0.82 + 0.18 * innerR);
                outR += envR * feR * envOcc;
                outG += envG * feG * envOcc;
                outB += envB * feB * envOcc;
              }

              const o = idxPix * 3;
              if (directSrgb) {
                color[o] = outR < 0 ? 0 : outR > 1 ? 1 : outR;
                color[o + 1] = outG < 0 ? 0 : outG > 1 ? 1 : outG;
                color[o + 2] = outB < 0 ? 0 : outB > 1 ? 1 : outB;
              } else {
                // Linear HDR radiance; tone mapping happens once per output pixel at resolve.
                color[o] = outR < 0 ? 0 : outR > 64 ? 64 : outR;
                color[o + 1] = outG < 0 ? 0 : outG > 64 ? 64 : outG;
                color[o + 2] = outB < 0 ? 0 : outB > 64 ? 64 : outB;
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
  // Computed on a half-resolution grid for large frames, then bilinearly
  // upsampled while resolving: low-frequency contact shading for 1/4 the work.
  let aoW = 0, aoY0 = 0, aoY1 = -1;
  let aoBuf: Float32Array | null = null;
  let aoColX0: Int32Array | null = null, aoColX1: Int32Array | null = null, aoColTX: Float32Array | null = null;
  if (aoStep > 0) {
    aoW = Math.ceil(W / aoStep);
    const aoH = Math.ceil(H / aoStep);
    aoY0 = Math.max(0, Math.floor(bandY0 / aoStep) - 1);
    aoY1 = Math.min(aoH - 1, Math.floor((bandY1 - 1) / aoStep) + 1);
    const aoRows = Math.max(1, aoY1 - aoY0 + 1);
    aoBuf = new Float32Array(aoW * aoRows).fill(1);
    const dirs: Array<[number, number]> = [
      [1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071],
      [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071],
    ];
    const radii = [0.55, 1.0];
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
    for (let ay = aoY0; ay <= aoY1; ay++) {
      const oy = Math.min(H - 1, ay * aoStep);
      const scy = oy * ssaa + half;
      const scyLocal = scy - rBandY0;
      if (scyLocal < 0 || scyLocal >= RHb) continue;
      const row0 = scyLocal * RW;
      const aoRow = (ay - aoY0) * aoW;
      for (let ax = 0; ax < aoW; ax++) {
        const ox = Math.min(W - 1, ax * aoStep);
        const scx = ox * ssaa + half;
        const ref = depth[row0 + scx];
        if (ref >= 1e30) continue;
        let occ = 0;
        let weight = 0;
        const invDepthScale = 1 / Math.max(1e-4, ref * 0.16);
        for (let k = 0; k < sampleCount; k++) {
          const pxx = scx + offX[k];
          const pyy = scyLocal + offY[k];
          if (pxx < 0 || pyy < 0 || pxx >= RW || pyy >= RHb) continue;
          const nd = depth[pyy * RW + pxx];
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
        aoBuf[aoRow + ax] = Math.max(0.35, 1 - (ao * 0.85 + edgeBoost));
      }
    }
    if (aoStep > 1) {
      aoColX0 = new Int32Array(W);
      aoColX1 = new Int32Array(W);
      aoColTX = new Float32Array(W);
      const maxX = aoW - 1;
      for (let x = 0; x < W; x++) {
        const gx = x / aoStep;
        const ix = Math.floor(gx);
        aoColTX[x] = gx - ix;
        aoColX0[x] = ix < 0 ? 0 : ix > maxX ? maxX : ix;
        aoColX1[x] = ix + 1 < 0 ? 0 : ix + 1 > maxX ? maxX : ix + 1;
      }
    }
  }

  // Resolve supersamples to RGBA8 with a touch of dithering.
  const out = new Uint8Array(W * outH * 4);
  const invSamples = 1 / (ssaa * ssaa);
  const fullSamples = ssaa * ssaa;
  const transparent = Boolean(opts.transparent);
  const ssaaStep = ssaa;
  for (let y = bandY0; y < bandY1; y++) {
    const oy = y - bandY0;
    const bgRow = oy * W;
    // AO bilinear taps for this output row.
    let aoRowA0 = 0, aoRowA1 = 0, aoTY = 0;
    if (aoBuf) {
      const gy = y / aoStep;
      const iy = Math.floor(gy);
      aoTY = gy - iy;
      const clampAy = (v: number): number => (v < aoY0 ? aoY0 : v > aoY1 ? aoY1 : v);
      aoRowA0 = (clampAy(iy) - aoY0) * aoW;
      aoRowA1 = (clampAy(iy + 1) - aoY0) * aoW;
    }
    const yRenderBase = y * ssaaStep;
    for (let x = 0; x < W; x++) {
      const xRender = x * ssaaStep;
      let ar = 0, ag = 0, ab = 0;
      let covered = 0;
      for (let sy = 0; sy < ssaaStep; sy++) {
        const rowBase = (yRenderBase + sy - rBandY0) * RW + xRender;
        for (let sx = 0; sx < ssaaStep; sx++) {
          const di = rowBase + sx;
          if (depth[di] < 1e30) {
            const co = di * 3;
            ar += color[co];
            ag += color[co + 1];
            ab += color[co + 2];
            covered++;
          }
        }
      }
      const o = (oy * W + x) * 4;
      if (covered === 0) {
        if (transparent) {
          out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0;
          continue;
        }
        const bgO = (bgRow + x) * 3;
        const n1 = 0.06711056 * x + 0.00583715 * y;
        const ign = 52.9829189 * (n1 - Math.floor(n1));
        const dither = (ign - Math.floor(ign)) - 0.5;
        out[o] = Math.max(0, Math.min(255, Math.round(bgBuf[bgO] * 255 + dither)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round(bgBuf[bgO + 1] * 255 + dither)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round(bgBuf[bgO + 2] * 255 + dither)));
        out[o + 3] = 255;
        continue;
      }
      let aoK = 1;
      if (aoBuf) {
        let ax0: number, ax1: number, tx: number;
        if (aoStep > 1) {
          ax0 = aoColX0![x]; ax1 = aoColX1![x]; tx = aoColTX![x];
        } else {
          const gx = x / aoStep;
          const ix = Math.floor(gx);
          tx = gx - ix;
          ax0 = ix < 0 ? 0 : ix >= aoW ? aoW - 1 : ix;
          ax1 = ix + 1 < 0 ? 0 : ix + 1 >= aoW ? aoW - 1 : ix + 1;
        }
        const a00 = aoBuf[aoRowA0 + ax0], a10 = aoBuf[aoRowA0 + ax1];
        const a01 = aoBuf[aoRowA1 + ax0], a11 = aoBuf[aoRowA1 + ax1];
        const topA = a00 + (a10 - a00) * tx;
        const botA = a01 + (a11 - a01) * tx;
        aoK = topA + (botA - topA) * aoTY;
      }
      const n1 = 0.06711056 * x + 0.00583715 * y;
      const ign = 52.9829189 * (n1 - Math.floor(n1));
      const dither = (ign - Math.floor(ign)) - 0.5;
      if (directSrgb) {
        // Diagnostic modes store display-space values directly.
        if (transparent) {
          ar /= covered;
          ag /= covered;
          ab /= covered;
        } else {
          if (covered < fullSamples) {
            const miss = fullSamples - covered;
            const bgO = (bgRow + x) * 3;
            ar += bgBuf[bgO] * miss;
            ag += bgBuf[bgO + 1] * miss;
            ab += bgBuf[bgO + 2] * miss;
          }
          ar *= invSamples;
          ag *= invSamples;
          ab *= invSamples;
        }
        ar *= aoK;
        ag *= aoK;
        ab *= aoK;
        out[o] = Math.max(0, Math.min(255, Math.round(ar * 255 + dither)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round(ag * 255 + dither)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round(ab * 255 + dither)));
      } else {
        // Beauty/clay: average linear HDR samples, mix backdrop in linear light for
        // anti-aliased edges, apply AO + exposure, then ACES tone-map once per pixel.
        if (transparent) {
          ar /= covered;
          ag /= covered;
          ab /= covered;
        } else if (covered < fullSamples) {
          const miss = fullSamples - covered;
          const bgO = (bgRow + x) * 3;
          ar += srgbToLinear(bgBuf[bgO]) * miss;
          ag += srgbToLinear(bgBuf[bgO + 1]) * miss;
          ab += srgbToLinear(bgBuf[bgO + 2]) * miss;
          ar *= invSamples;
          ag *= invSamples;
          ab *= invSamples;
        } else {
          ar *= invSamples;
          ag *= invSamples;
          ab *= invSamples;
        }
        ar *= aoK;
        ag *= aoK;
        ab *= aoK;
        toneMapLinear(ar, ag, ab, exposure, toneOut);
        out[o] = Math.max(0, Math.min(255, Math.round(toneOut[0] * 255 + dither)));
        out[o + 1] = Math.max(0, Math.min(255, Math.round(toneOut[1] * 255 + dither)));
        out[o + 2] = Math.max(0, Math.min(255, Math.round(toneOut[2] * 255 + dither)));
      }
      out[o + 3] = transparent ? Math.round((covered / fullSamples) * 255) : 255;
    }
  }
  return { width: W, height: outH, rgba: out };
}

export function renderView(asset: CompiledAsset, opts: ViewOptions): RenderedImage {
  return renderViewPrepared(prepareScene(asset), opts);
}

// ---------------------------------------------------------------------------
// Hero shot
// ---------------------------------------------------------------------------

export interface RenderStyle {
  /** Lighting preset for beauty/clay previews (default "studio"). */
  lighting?: LightingPreset;
  /** Exposure multiplier before tone mapping (default 1). */
  exposure?: number;
}

export interface HeroOptions {
  /** Square edge in pixels (convenience; keeps legacy square output). */
  size?: number;
  /** Explicit output width in pixels (default 1280). */
  width?: number;
  /** Explicit output height in pixels (default 960 at 4:3). */
  height?: number;
  ssaa?: number;
  azimuth?: number;
  elevation?: number;
  fov?: number;
  fill?: number;
  ssao?: boolean;
  lighting?: LightingPreset;
  exposure?: number;
  /** @internal Render one horizontal band [y0, y1) for parallel rendering. */
  band?: [number, number];
}

/** Resolve hero output dimensions (default 4:3, 1280x960). */
export function heroDimensions(opts: HeroOptions = {}): { width: number; height: number } {
  if (opts.size !== undefined && opts.width === undefined && opts.height === undefined) {
    const size = Math.max(8, Math.floor(opts.size));
    return { width: size, height: size };
  }
  const width = Math.max(8, Math.floor(opts.width ?? 1280));
  const height = Math.max(8, Math.floor(opts.height ?? Math.round(width * 0.75)));
  return { width, height };
}

/** View options for the hero shot (shared by serial and tile-worker paths). */
export function heroViewOptions(opts: HeroOptions = {}): ViewOptions {
  const dims = heroDimensions(opts);
  return {
    width: dims.width,
    height: dims.height,
    azimuth: opts.azimuth ?? -35,
    elevation: opts.elevation ?? 19,
    fov: opts.fov ?? 30,
    fill: opts.fill ?? 0.85,
    ssaa: opts.ssaa ?? 2,
    ground: true,
    shadow: true,
    ssao: opts.ssao ?? true,
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
    ...(opts.band ? { band: opts.band } : {}),
  };
}

export function renderHero(asset: CompiledAsset, opts: HeroOptions = {}): RenderedImage {
  return renderViewPrepared(prepareScene(asset), heroViewOptions(opts));
}

// ---------------------------------------------------------------------------
// Six-view turnaround sheet
// ---------------------------------------------------------------------------

export interface SheetOptions extends RenderStyle {
  tileWidth?: number;
  tileHeight?: number;
  ssaa?: number;
  fov?: number;
  glbBytes?: number;
  ssao?: boolean;
  /** Pre-rendered tiles (indexed like SHEET_VIEWS); skips rendering each view. */
  tiles?: Array<RenderedImage | undefined>;
}

export interface SheetView {
  label: string;
  azimuth: number;
  elevation: number;
}

export const SHEET_VIEWS: SheetView[] = [
  { label: "01  THREE-QUARTER", azimuth: -35, elevation: 19 },
  { label: "02  FRONT", azimuth: 0, elevation: 10 },
  { label: "03  RIGHT", azimuth: 90, elevation: 10 },
  { label: "04  BACK", azimuth: 180, elevation: 10 },
  { label: "05  LEFT", azimuth: 270, elevation: 10 },
  { label: "06  TOP", azimuth: 0, elevation: 78 },
];

/** View options for one turnaround tile (shared by serial and worker paths). */
export function sheetViewOptions(
  index: number,
  tileWidth: number,
  tileHeight: number,
  ssaa: number,
  fov: number,
  ssao: boolean,
  style: RenderStyle = {},
): ViewOptions {
  const view = SHEET_VIEWS[index];
  return {
    width: tileWidth,
    height: tileHeight,
    azimuth: view.azimuth,
    elevation: view.elevation,
    fov,
    fill: 0.86,
    ssaa,
    ground: true,
    shadow: true,
    ssao,
    ...(style.lighting !== undefined ? { lighting: style.lighting } : {}),
    ...(style.exposure !== undefined ? { exposure: style.exposure } : {}),
  };
}

/** Render the tile for one turnaround view. */
export function renderSheetViewTile(
  prepared: PreparedScene,
  index: number,
  tileWidth: number,
  tileHeight: number,
  ssaa: number,
  fov: number,
  ssao: boolean,
  style: RenderStyle = {},
): RenderedImage {
  return renderViewPrepared(prepared, sheetViewOptions(index, tileWidth, tileHeight, ssaa, fov, ssao, style));
}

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
  const allTiled = Boolean(opts.tiles && SHEET_VIEWS.every((_, i) => opts.tiles![i]));
  const prepared = allTiled ? null : prepareScene(asset);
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
  const bg = parseColor(asset.background, "background");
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

  // Tiles (may be pre-rendered in parallel workers).
  const sheetStyle: RenderStyle = {
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
  };
  for (let i = 0; i < SHEET_VIEWS.length; i++) {
    const view = SHEET_VIEWS[i];
    const col = i % cols, row = Math.floor(i / cols);
    const x0 = margin + col * (tileW + gap);
    const y0 = headerH + row * (tileH + gap);
    const tile = opts.tiles?.[i] ?? renderSheetViewTile(prepared!, i, tileW, tileH, ssaa, fov, opts.ssao ?? true, sheetStyle);
    blitTile(sheet, W, H, tile, x0, y0);
    drawText(sheet, W, H, view.label, x0 + 18, y0 + tileH - 32, {
      scale: 1.65,
      color: [224, 234, 244],
      shadow: [5, 9, 13],
      tracking: 0.08,
    });
  }

  // Header.
  const accent: [number, number, number] = [224, 169, 72];
  fillRect(sheet, W, H, margin, 20, 4, 36, accent[0], accent[1], accent[2]);
  const stats = asset.stats;
  const line1 = `${formatInt(stats.triangles)} TRIS  ·  ${formatInt(stats.vertices)} VERTS  ·  ${stats.parts} PARTS`;
  const line2Parts = [`${stats.materials} MATERIALS`, `${stats.nodes} NODES`];
  if (opts.glbBytes !== undefined) line2Parts.unshift(`${(opts.glbBytes / 1024).toFixed(1)} KB GLB`);
  const line2 = line2Parts.join("  ·  ");
  const statsW = Math.max(textWidth(line1, 1.8), textWidth(line2, 1.5));
  const titleText = asset.title.toUpperCase();
  const titleX = margin + 18;
  const availTitle = W - margin * 2 - 18 - statsW - 28;
  let titleScale = 4.0;
  while (titleScale > 1.6 && textWidth(titleText, titleScale, 0.015) > availTitle) titleScale -= 0.2;
  drawText(sheet, W, H, titleText, titleX, 17, {
    scale: titleScale,
    color: [240, 245, 250],
    tracking: 0.015,
  });
  const subtitle = `TIDEFORGE 0.4.0  ·  GLTF 2.0 BINARY  ·  +Y UP  ·  ${asset.units.toUpperCase()}`;
  const subtitleScale = textWidth(subtitle, 1.5, 0.08) <= availTitle ? 1.5 : 1.3;
  drawText(sheet, W, H, subtitle, titleX, 49, {
    scale: subtitleScale,
    color: [133, 152, 172],
    tracking: 0.08,
  });
  drawText(sheet, W, H, line1, W - margin, 21, {
    scale: 1.8,
    color: [228, 236, 244],
    align: "right",
    tracking: 0.03,
  });
  drawText(sheet, W, H, line2, W - margin, 45, {
    scale: 1.5,
    color: [150, 170, 189],
    align: "right",
    tracking: 0.07,
  });
  fillRect(sheet, W, H, margin, 74, W - margin * 2, 1, 255, 255, 255, 0.07);

  // Footer.
  const footerY = H - 29;
  const size = asset.bounds.size;
  const dims = `${size[0].toFixed(2)} × ${size[1].toFixed(2)} × ${size[2].toFixed(2)}`;
  const footerRight = `BOUNDS ${dims} ${asset.units === "meters" ? "M" : asset.units.toUpperCase()}`;
  drawText(sheet, W, H, "PROCEDURAL GLB  ·  SEED-FREE DETERMINISTIC BUILD", margin, footerY, {
    scale: 1.4,
    color: [110, 130, 151],
    tracking: 0.08,
  });
  drawText(sheet, W, H, footerRight, W - margin, footerY, {
    scale: 1.4,
    color: [110, 130, 151],
    align: "right",
    tracking: 0.06,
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
  /** Pre-rendered tiles (indexed like DIAG_VIEWS); skips rendering each view. */
  tiles?: Array<RenderedImage | undefined>;
}

export const DIAG_VIEWS: Array<{ label: string; mode: RenderMode }> = [
  { label: "01  WIREFRAME", mode: "wireframe" },
  { label: "02  NORMALS", mode: "normals" },
  { label: "03  ALBEDO", mode: "albedo" },
  { label: "04  UV CHECKER", mode: "uv" },
];

/** View options for one diagnostic tile (shared by serial and worker paths). */
export function diagViewOptions(index: number, tileWidth: number, tileHeight: number, ssaa: number): ViewOptions {
  const view = DIAG_VIEWS[index];
  return {
    width: tileWidth,
    height: tileHeight,
    azimuth: -35,
    elevation: 19,
    fov: 28,
    fill: 0.85,
    ssaa,
    ground: false,
    shadow: false,
    mode: view.mode,
  };
}

/** Render one diagnostic tile. */
export function renderDiagViewTile(
  prepared: PreparedScene,
  index: number,
  tileWidth: number,
  tileHeight: number,
  ssaa: number,
): RenderedImage {
  return renderViewPrepared(prepared, diagViewOptions(index, tileWidth, tileHeight, ssaa));
}

export function renderDiagnosticSheet(asset: CompiledAsset, opts: DiagnosticSheetOptions = {}): RenderedImage {
  const allTiled = Boolean(opts.tiles && DIAG_VIEWS.every((_, i) => opts.tiles![i]));
  const prepared = allTiled ? null : prepareScene(asset);
  const tileW = Math.max(200, Math.floor(opts.tileWidth ?? 560));
  const tileH = Math.max(150, Math.floor(opts.tileHeight ?? 400));
  const ssaa = opts.ssaa ?? 2;
  const cols = 2, rows = 2;
  const margin = 24, gap = 16, headerH = 76, footerH = 40;
  const W = margin * 2 + cols * tileW + (cols - 1) * gap;
  const H = headerH + rows * tileH + (rows - 1) * gap + footerH;
  const sheet = new Uint8Array(W * H * 4);

  const bg = parseColor(asset.background, "background");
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
    const tile = opts.tiles?.[i] ?? renderDiagViewTile(prepared!, i, tileW, tileH, ssaa);
    blitTile(sheet, W, H, tile, x0, y0);
    const chipX = x0 + 14, chipY = y0 + tileH - 40;
    const labelW = textWidth(view.label, 1.6, 0.08);
    fillRect(sheet, W, H, chipX, chipY, labelW + 24, 28, 7, 11, 16, 0.78);
    fillRect(sheet, W, H, chipX, chipY, 3, 28, 224, 169, 72, 0.95);
    drawText(sheet, W, H, view.label, chipX + 14, chipY + 10, {
      scale: 1.6,
      color: [236, 242, 248],
      tracking: 0.08,
    });
  }

  const accent: [number, number, number] = [224, 169, 72];
  fillRect(sheet, W, H, margin, 18, 4, 35, accent[0], accent[1], accent[2]);
  const stats = asset.stats;
  const title = asset.title.toUpperCase();
  const titleX = margin + 18;
  const line1 = `${formatInt(stats.triangles)} TRIS  ·  ${formatInt(stats.vertices)} VERTS  ·  ${stats.parts} PARTS`;
  const line2 = "DIAGNOSTICS  ·  AGENT SANITY VIEWS";
  const availTitle = W - margin * 2 - 18 - Math.max(textWidth(line1, 1.8), textWidth(line2, 1.5)) - 28;
  let titleScale = 3.8;
  while (titleScale > 1.6 && textWidth(title, titleScale, 0.015) > availTitle) titleScale -= 0.2;
  drawText(sheet, W, H, title, titleX, 16, {
    scale: titleScale,
    color: [240, 245, 250],
    tracking: 0.015,
  });
  drawText(sheet, W, H, "TIDEFORGE 0.4.0  ·  DIAGNOSTIC VIEWS", titleX, 46, {
    scale: 1.5,
    color: [133, 152, 172],
    tracking: 0.08,
  });
  drawText(sheet, W, H, line1, W - margin, 19, {
    scale: 1.8,
    color: [228, 236, 244],
    align: "right",
    tracking: 0.03,
  });
  drawText(sheet, W, H, line2, W - margin, 43, {
    scale: 1.5,
    color: [150, 170, 189],
    align: "right",
    tracking: 0.07,
  });
  fillRect(sheet, W, H, margin, 68, W - margin * 2, 1, 255, 255, 255, 0.07);
  const footerY = H - 28;
  const glbNote = opts.glbBytes !== undefined ? `  ·  ${(opts.glbBytes / 1024).toFixed(1)} KB GLB` : "";
  drawText(sheet, W, H, `WIREFRAME  ·  NORMALS (RGB = XYZ)  ·  ALBEDO  ·  UV CHECKER${glbNote}`, margin, footerY, {
    scale: 1.4,
    color: [110, 130, 151],
    tracking: 0.07,
  });
  return { width: W, height: H, rgba: sheet };
}

// ---------------------------------------------------------------------------
// Default four-angle views sheet (2x2 grid, 2048 square by default)
// ---------------------------------------------------------------------------

export interface ViewAngle {
  label: string;
  azimuth: number;
  elevation: number;
}

/** Four evenly spaced three-quarter orbit views: every side in one 2x2 image. */
export const VIEW_ANGLES: ViewAngle[] = [
  { label: "01  AZ -35  EL 19", azimuth: -35, elevation: 19 },
  { label: "02  AZ 55  EL 19", azimuth: 55, elevation: 19 },
  { label: "03  AZ 145  EL 19", azimuth: 145, elevation: 19 },
  { label: "04  AZ 235  EL 19", azimuth: 235, elevation: 19 },
];

export interface ViewsSheetOptions extends RenderStyle {
  /** Overall square edge in pixels; split into a 2x2 grid. Default 2048. */
  totalSize?: number;
  ssaa?: number;
  fov?: number;
  ssao?: boolean;
  /** Pre-rendered tiles (indexed like VIEW_ANGLES); skips rendering each tile. */
  tiles?: Array<RenderedImage | undefined>;
}

/** Per-tile edge for an overall square edge (even split, min 256 px per tile). */
export function viewsTileSize(totalSize: number): number {
  return Math.max(256, Math.floor(Math.max(512, totalSize) / 2));
}

/** View options for one four-angle tile (shared by serial and worker paths). */
export function viewsTileOptions(
  index: number,
  tileSize: number,
  ssaa: number,
  fov: number,
  ssao: boolean,
  style: RenderStyle = {},
): ViewOptions {
  const view = VIEW_ANGLES[index];
  return {
    width: tileSize,
    height: tileSize,
    azimuth: view.azimuth,
    elevation: view.elevation,
    fov,
    fill: 0.86,
    ssaa,
    ground: true,
    shadow: true,
    ssao,
    ...(style.lighting !== undefined ? { lighting: style.lighting } : {}),
    ...(style.exposure !== undefined ? { exposure: style.exposure } : {}),
  };
}

/** Render one tile of the four-angle views sheet. */
export function renderViewsTile(
  prepared: PreparedScene,
  index: number,
  tileSize: number,
  ssaa: number,
  fov: number,
  ssao: boolean,
  style: RenderStyle = {},
): RenderedImage {
  return renderViewPrepared(prepared, viewsTileOptions(index, tileSize, ssaa, fov, ssao, style));
}

/** Compose four rendered tiles into one 2x2 image with corner labels. */
export function composeViewsSheet(tiles: RenderedImage[]): RenderedImage {
  const first = tiles[0];
  if (!first || tiles.length !== VIEW_ANGLES.length) {
    throw new Error(`composeViewsSheet needs ${VIEW_ANGLES.length} tiles`);
  }
  const tileW = first.width;
  const tileH = first.height;
  const W = tileW * 2;
  const H = tileH * 2;
  const sheet = new Uint8Array(W * H * 4);
  const scale = tileW >= 800 ? 2.2 : 1.4;
  const pad = tileW >= 800 ? 18 : 9;
  const chipH = Math.round(scale * 8) + (tileW >= 800 ? 22 : 12);
  for (let i = 0; i < VIEW_ANGLES.length; i++) {
    const tile = tiles[i];
    const x0 = (i % 2) * tileW;
    const y0 = Math.floor(i / 2) * tileH;
    blitTile(sheet, W, H, tile, x0, y0);
    const label = VIEW_ANGLES[i].label;
    const textW = textWidth(label, scale, 0.08);
    const chipX = x0 + pad;
    const chipY = y0 + tileH - chipH - pad;
    const chipW = Math.ceil(textW) + pad * 2 + 4;
    fillRect(sheet, W, H, chipX, chipY, chipW, chipH, 7, 11, 16, 0.76);
    fillRect(sheet, W, H, chipX, chipY, tileW >= 800 ? 4 : 3, chipH, 224, 169, 72, 0.95);
    drawText(sheet, W, H, label, chipX + pad + 2, chipY + Math.round((chipH - Math.round(scale * 8)) / 2), {
      scale,
      color: [236, 242, 248],
      tracking: 0.08,
    });
  }
  return { width: W, height: H, rgba: sheet };
}

/** Render the default four-angle views sheet (2x2 grid, 2048x2048 by default). */
export function renderViewsSheet(asset: CompiledAsset, opts: ViewsSheetOptions = {}): RenderedImage {
  const ssaa = opts.ssaa ?? 2;
  const fov = opts.fov ?? 30;
  const ssao = opts.ssao ?? true;
  const tileSize = viewsTileSize(opts.totalSize ?? 2048);
  const allTiled = Boolean(opts.tiles && VIEW_ANGLES.every((_, i) => opts.tiles![i]));
  const prepared = allTiled ? null : prepareScene(asset);
  const style: RenderStyle = {
    ...(opts.lighting !== undefined ? { lighting: opts.lighting } : {}),
    ...(opts.exposure !== undefined ? { exposure: opts.exposure } : {}),
  };
  const tiles: RenderedImage[] = VIEW_ANGLES.map(
    (_, i) => opts.tiles?.[i] ?? renderViewsTile(prepared!, i, tileSize, ssaa, fov, ssao, style),
  );
  return composeViewsSheet(tiles);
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
// Antialiased typography from the embedded Lato glyph atlas
// ---------------------------------------------------------------------------

let FONT_ATLAS: Uint8Array | null = null;

function getFontAtlas(): Uint8Array {
  if (FONT_ATLAS === null) {
    const bin = atob(FONT_ALPHA_B64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    FONT_ATLAS = out;
  }
  return FONT_ATLAS;
}

const SPACE_GLYPH: FontGlyph = FONT_GLYPHS[" "];

function glyphFor(ch: string): FontGlyph {
  return FONT_GLYPHS[ch] ?? FONT_GLYPHS["?"] ?? SPACE_GLYPH;
}

/** Map the public text scale to font pixel size (scale 1 ≈ 8px, 2 ≈ 16px). */
function fontPx(scale: number): number {
  return Math.max(6, Math.round(scale * 8));
}

interface ScaledGlyph {
  adv: number;
  xoff: number;
  ytop: number;
  w: number;
  h: number;
  alpha: Uint8Array;
}

const scaledGlyphCache = new Map<string, ScaledGlyph | null>();
const EMPTY_ALPHA = new Uint8Array(0);

/** Downsample one glyph from the 64px atlas to the target pixel size (cached). */
function getScaledGlyph(ch: string, px: number): ScaledGlyph | null {
  const key = ch + "|" + px;
  const hit = scaledGlyphCache.get(key);
  if (hit !== undefined) return hit;
  const atlas = getFontAtlas();
  const g = glyphFor(ch);
  const [adv, xoff, ytop, w, h, ax, ay] = g;
  const sc = px / FONT_SIZE;
  const outAdv = adv * sc;
  if (w === 0 || h === 0) {
    const empty = { adv: outAdv, xoff: 0, ytop: 0, w: 0, h: 0, alpha: EMPTY_ALPHA };
    scaledGlyphCache.set(key, empty);
    return empty;
  }
  const tw = Math.max(1, Math.round(w * sc));
  const th = Math.max(1, Math.round(h * sc));
  const alpha = new Uint8Array(tw * th);
  const invW = w / tw;
  const invH = h / th;
  for (let dy = 0; dy < th; dy++) {
    const sy = (dy + 0.5) * invH - 0.5;
    const y0 = sy < 0 ? 0 : sy >= h - 1 ? h - 1 : sy | 0;
    const y1 = y0 + 1 < h ? y0 + 1 : h - 1;
    const fy = sy < 0 ? 0 : sy > y0 + 1 ? 1 : sy - y0;
    const row0 = (ay + y0) * FONT_ATLAS_WIDTH + ax;
    const row1 = (ay + y1) * FONT_ATLAS_WIDTH + ax;
    for (let dx = 0; dx < tw; dx++) {
      const sx = (dx + 0.5) * invW - 0.5;
      const x0 = sx < 0 ? 0 : sx >= w - 1 ? w - 1 : sx | 0;
      const x1 = x0 + 1 < w ? x0 + 1 : w - 1;
      const fx = sx < 0 ? 0 : sx > x0 + 1 ? 1 : sx - x0;
      const a00 = atlas[row0 + x0];
      const a10 = atlas[row0 + x1];
      const a01 = atlas[row1 + x0];
      const a11 = atlas[row1 + x1];
      const top = a00 + (a10 - a00) * fx;
      const bot = a01 + (a11 - a01) * fx;
      alpha[dy * tw + dx] = top + (bot - top) * fy;
    }
  }
  const out: ScaledGlyph = {
    adv: outAdv,
    xoff: Math.round(xoff * sc),
    ytop: Math.round(ytop * sc),
    w: tw,
    h: th,
    alpha,
  };
  scaledGlyphCache.set(key, out);
  return out;
}

export function textWidth(text: string, scale: number, tracking = 0): number {
  if (text.length === 0) return 0;
  const px = fontPx(scale);
  const sc = px / FONT_SIZE;
  let w = 0;
  let count = 0;
  for (const ch of text) {
    w += glyphFor(ch)[0] * sc;
    count++;
  }
  w += tracking * px * Math.max(0, count - 1);
  return Math.round(w);
}

export interface TextDrawOptions {
  scale?: number;
  color: [number, number, number];
  align?: "left" | "right";
  shadow?: [number, number, number] | null;
  /** Extra letter spacing as a fraction of the font size (e.g. 0.08). */
  tracking?: number;
}

/** Draw antialiased text into an RGBA buffer. Returns the x advance in pixels. */
export function drawText(
  rgba: Uint8Array,
  width: number,
  height: number,
  text: string,
  x: number,
  y: number,
  opts: TextDrawOptions,
): number {
  if (text.length === 0) return 0;
  const px = fontPx(opts.scale ?? 1);
  const sc = px / FONT_SIZE;
  const tracking = (opts.tracking ?? 0) * px;
  let total = 0;
  let glyphCount = 0;
  for (const ch of text) {
    total += glyphFor(ch)[0] * sc;
    glyphCount++;
  }
  total += tracking * Math.max(0, glyphCount - 1);
  const startX = opts.align === "right" ? x - total : x;
  const capH = Math.round(FONT_CAP_HEIGHT * sc);
  const baseline = Math.round(y) + capH;

  const drawPass = (ox: number, oy: number, color: [number, number, number], alphaMul: number): void => {
    let cursor = startX;
    for (const ch of text) {
      const g = getScaledGlyph(ch, px);
      if (g !== null && g.w > 0) {
        const gx = Math.round(cursor) + g.xoff + ox;
        const gy = baseline + g.ytop + oy;
        for (let dy = 0; dy < g.h; dy++) {
          const py = gy + dy;
          if (py < 0 || py >= height) continue;
          const rowOff = dy * g.w;
          for (let dx = 0; dx < g.w; dx++) {
            const a = (g.alpha[rowOff + dx] / 255) * alphaMul;
            if (a <= 0.004) continue;
            const pxx = gx + dx;
            if (pxx < 0 || pxx >= width) continue;
            const o = (py * width + pxx) * 4;
            const inv = 1 - a;
            rgba[o] = Math.round(rgba[o] * inv + color[0] * a);
            rgba[o + 1] = Math.round(rgba[o + 1] * inv + color[1] * a);
            rgba[o + 2] = Math.round(rgba[o + 2] * inv + color[2] * a);
            rgba[o + 3] = 255;
          }
        }
      }
      cursor += (g !== null ? g.adv : 0) + tracking;
    }
  };
  if (opts.shadow) drawPass(1, 1, opts.shadow, 0.55);
  drawPass(0, 0, opts.color, 1);
  return Math.round(total);
}

// ---------------------------------------------------------------------------
// PNG encoder (RGBA8, unfiltered scanlines, zlib via node:zlib)
// ---------------------------------------------------------------------------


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
export function encodePng(width: number, height: number, rgba: Uint8Array, level = 3): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error("encodePng: width and height must be positive integers");
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`encodePng: expected ${width * height * 4} RGBA bytes, got ${rgba.length}`);
  }
  const stride = width * 4;
  // Filter type 0 (None): for smooth shaded renders zlib compresses raw rows
  // smaller and ~3x faster than per-byte Paeth prediction, and rows copy via set().
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const src = y * stride;
    const dst = y * (stride + 1);
    raw[dst] = 0;
    raw.set(rgba.subarray(src, src + stride), dst + 1);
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
