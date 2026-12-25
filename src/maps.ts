// Procedural PBR maps (albedo / normal / ORM) + deterministic pure-JS PNG
// encoder. Everything here uses integer/float math with no platform zlib, so
// Node and the tiny binary produce byte-identical PNGs and GLBs.
import {
  MAP_SIZES,
  linearToSrgb,
  texturePattern,
  type MapSize,
  type TextureKind,
} from "./core.ts";

export type MapChannel = "albedo" | "normal" | "orm";

interface KindMapParams {
  lo: number;
  hi: number;
  /** Normal-map slope scale (tuned per pattern contrast). */
  strength: number;
  ao: [number, number];
  rough: [number, number];
  metal: number;
}

const PARAMS: Record<TextureKind, KindMapParams> = {
  wood: { lo: 0.66, hi: 1.0, strength: 2.2, ao: [0.86, 1], rough: [0.62, 0.86], metal: 0 },
  metal: { lo: 0.74, hi: 1.0, strength: 1.2, ao: [0.95, 1], rough: [0.22, 0.44], metal: 1 },
  fabric: { lo: 0.72, hi: 1.0, strength: 2.4, ao: [0.78, 1], rough: [0.8, 0.94], metal: 0 },
  stone: { lo: 0.42, hi: 1.0, strength: 3.0, ao: [0.72, 1], rough: [0.74, 0.94], metal: 0 },
  brick: { lo: 0.54, hi: 1.0, strength: 3.2, ao: [0.68, 1], rough: [0.78, 0.92], metal: 0 },
  concrete: { lo: 0.55, hi: 1.0, strength: 1.8, ao: [0.8, 1], rough: [0.8, 0.95], metal: 0 },
  rust: { lo: 0.4, hi: 1.0, strength: 2.6, ao: [0.74, 1], rough: [0.62, 0.9], metal: 0.08 },
  leather: { lo: 0.55, hi: 1.0, strength: 2.0, ao: [0.8, 1], rough: [0.4, 0.68], metal: 0 },
  paint: { lo: 0.86, hi: 1.0, strength: 0.6, ao: [0.96, 1], rough: [0.18, 0.34], metal: 0 },
  checker: { lo: 0.58, hi: 0.84, strength: 2.5, ao: [0.9, 1], rough: [0.5, 0.75], metal: 0 },
  skin: { lo: 0.55, hi: 1.0, strength: 1.1, ao: [0.9, 1], rough: [0.4, 0.62], metal: 0 },
  nylon: { lo: 0.58, hi: 1.0, strength: 2.0, ao: [0.84, 1], rough: [0.58, 0.78], metal: 0 },
  ripstop: { lo: 0.55, hi: 1.0, strength: 2.3, ao: [0.82, 1], rough: [0.7, 0.88], metal: 0 },
  denim: { lo: 0.55, hi: 1.0, strength: 2.2, ao: [0.8, 1], rough: [0.76, 0.92], metal: 0 },
  rubber: { lo: 0.6, hi: 1.0, strength: 1.9, ao: [0.86, 1], rough: [0.72, 0.9], metal: 0 },
  camo: { lo: 0.2, hi: 0.88, strength: 1.6, ao: [0.86, 1], rough: [0.74, 0.9], metal: 0 },
};

// Woodland camo zones: olive drab, khaki, spruce and earth brown (sRGB).
const CAMO_COLORS: Array<[number, number, number, number]> = [
  [0.24, 93, 101, 71],
  [0.44, 156, 139, 98],
  [0.64, 59, 69, 54],
  [0.84, 94, 70, 50],
];

function camoAlbedo(h: Float32Array, size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = h[i];
    let best = 0;
    let bd = 9;
    for (let z = 0; z < CAMO_COLORS.length; z++) {
      const d = Math.abs(v - CAMO_COLORS[z][0]);
      if (d < bd) { bd = d; best = z; }
    }
    const zone = CAMO_COLORS[best];
    // Subtle yarn grain inside each colour field (height offset is +/- 0.025).
    const grain = 1 + (v - zone[0]) * 3.2;
    const o = i * 4;
    out[o] = Math.max(0, Math.min(255, Math.round(zone[1] * grain)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(zone[2] * grain)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(zone[3] * grain)));
    out[o + 3] = 255;
  }
  return out;
}

const heightCache = new Map<string, Float32Array>();

/** Height field is shared by albedo/normal/ORM of the same kind + resolution. */
function heightField(kind: TextureKind, size: number): Float32Array {
  const key = `${kind}:${size}`;
  const hit = heightCache.get(key);
  if (hit) return hit;
  const h = new Float32Array(size * size);
  const inv = 1 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = texturePattern(kind, (x + 0.5) * inv, (y + 0.5) * inv);
    }
  }
  heightCache.set(key, h);
  return h;
}

function albedoFromHeight(kind: TextureKind, h: Float32Array, size: number): Uint8Array {
  if (kind === "camo") return camoAlbedo(h, size);
  const p = PARAMS[kind];
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const t = Math.max(0, Math.min(1, (h[i] - p.lo) / (p.hi - p.lo)));
    // Linear multiplier 0.45..1.0 encoded as sRGB.
    const lin = 0.45 + 0.55 * t;
    const v = Math.max(0, Math.min(255, Math.round(linearToSrgb(lin) * 255)));
    const o = i * 4;
    out[o] = v;
    out[o + 1] = v;
    out[o + 2] = v;
    out[o + 3] = 255;
  }
  return out;
}

function normalFromHeight(kind: TextureKind, h: Float32Array, size: number): Uint8Array {
  const p = PARAMS[kind];
  // Camo is a colour-only pattern: its normals come from the underlying fabric weave.
  const hn = kind === "camo" ? heightField("fabric", size) : h;
  const out = new Uint8Array(size * size * 4);
  const mask = size - 1;
  // Scale slope with resolution so 256 and 512 read with similar relief.
  const slope = (p.strength * size) / 512;
  for (let y = 0; y < size; y++) {
    const y0 = ((y - 1) & mask) * size;
    const y1 = ((y + 1) & mask) * size;
    const row = y * size;
    for (let x = 0; x < size; x++) {
      const x0 = (x - 1) & mask;
      const x1 = (x + 1) & mask;
      // Sobel-like central differences for smooth, tileable normals.
      const dx = (hn[row + x1] - hn[row + x0]) * slope;
      const dy = (hn[y1 + x] - hn[y0 + x]) * slope;
      // OpenGL / glTF +Y-up green: +G points toward the top of the image (-v).
      let nx = -dx, ny = dy, nz = 1;
      const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= l; ny *= l; nz *= l;
      const o = (row + x) * 4;
      out[o] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      out[o + 3] = 255;
    }
  }
  return out;
}

function ormFromHeight(kind: TextureKind, h: Float32Array, size: number): Uint8Array {
  const p = PARAMS[kind];
  // Camo colour zones should not create roughness bands: sample weave detail instead.
  const ho = kind === "camo" ? heightField("fabric", size) : h;
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const t = Math.max(0, Math.min(1, (ho[i] - p.lo) / (p.hi - p.lo)));
    const ao = p.ao[0] + (p.ao[1] - p.ao[0]) * t;
    const rough = p.rough[1] + (p.rough[0] - p.rough[1]) * t;
    const o = i * 4;
    out[o] = Math.max(0, Math.min(255, Math.round(ao * 255)));
    out[o + 1] = Math.max(0, Math.min(255, Math.round(rough * 255)));
    out[o + 2] = Math.max(0, Math.min(255, Math.round(p.metal * 255)));
    out[o + 3] = 255;
  }
  return out;
}

const mapCache = new Map<string, Uint8Array>();

/** Deterministic RGBA map pixels for a kind + channel + resolution (cached). */
export function getMapData(kind: TextureKind, channel: MapChannel, size: MapSize): Uint8Array {
  const key = `${kind}:${channel}:${size}`;
  const hit = mapCache.get(key);
  if (hit) return hit;
  const h = heightField(kind, size);
  let data: Uint8Array;
  if (channel === "albedo") data = albedoFromHeight(kind, h, size);
  else if (channel === "normal") data = normalFromHeight(kind, h, size);
  else data = ormFromHeight(kind, h, size);
  mapCache.set(key, data);
  return data;
}

// ---------------------------------------------------------------------------
// Pure-JS deterministic PNG (fixed-Huffman deflate). No platform zlib use, so
// Node and QuickJS tiny produce identical bytes.
// ---------------------------------------------------------------------------

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data: Uint8Array, start: number, end: number): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

class BitWriter {
  buf: Uint8Array;
  len = 0;
  bits = 0;
  nbits = 0;

  constructor(cap: number) {
    this.buf = new Uint8Array(Math.max(256, cap));
  }

  ensure(extra: number): void {
    if (this.len + extra <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.len + extra) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }

  /** Write `n` bits LSB-first. */
  write(value: number, n: number): void {
    this.bits |= value << this.nbits;
    this.nbits += n;
    while (this.nbits >= 8) {
      this.ensure(1);
      this.buf[this.len++] = this.bits & 0xff;
      this.bits >>>= 8;
      this.nbits -= 8;
    }
  }

  finish(): Uint8Array {
    if (this.nbits > 0) {
      this.ensure(1);
      this.buf[this.len++] = this.bits & 0xff;
      this.bits = 0;
      this.nbits = 0;
    }
    return this.buf.slice(0, this.len);
  }
}

function revBits(v: number, n: number): number {
  let r = 0;
  for (let b = 0; b < n; b++) {
    r = (r << 1) | ((v >>> b) & 1);
  }
  return r;
}

const LIT_CODE = new Uint16Array(288);
const LIT_LEN = new Uint8Array(288);
for (let s = 0; s < 288; s++) {
  if (s <= 143) { LIT_CODE[s] = revBits(0x30 + s, 8); LIT_LEN[s] = 8; }
  else if (s <= 255) { LIT_CODE[s] = revBits(0x190 + s - 144, 9); LIT_LEN[s] = 9; }
  else if (s <= 279) { LIT_CODE[s] = revBits(s - 256, 7); LIT_LEN[s] = 7; }
  else { LIT_CODE[s] = revBits(0xc0 + s - 280, 8); LIT_LEN[s] = 8; }
}

const DIST_CODE = new Uint8Array(30);
for (let d = 0; d < 30; d++) DIST_CODE[d] = revBits(d, 5);

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

function deflateFixed(src: Uint8Array): Uint8Array {
  const out = new BitWriter(Math.max(256, (src.length / 2) | 0));
  // zlib header: deflate, 32K window, no preset dictionary.
  out.write(0x78, 8);
  out.write(0x01, 8);
  // Single final fixed-Huffman block: BFINAL=1, BTYPE=01.
  out.write(1, 1);
  out.write(1, 2);

  const n = src.length;
  const HASH_SIZE = 1 << 15;
  const head = new Int32Array(HASH_SIZE).fill(-1);
  const prev = new Int32Array(32768).fill(-1);
  const emitLit = (b: number): void => {
    out.write(LIT_CODE[b], LIT_LEN[b]);
  };
  const hashAt = (i: number): number =>
    ((src[i] << 10) ^ (src[i + 1] << 5) ^ src[i + 2]) & (HASH_SIZE - 1);
  const insert = (i: number): void => {
    if (i + 2 >= n) return;
    const h = hashAt(i);
    prev[i & 32767] = head[h];
    head[h] = i;
  };

  let i = 0;
  while (i < n) {
    let bestLen = 0, bestDist = 0;
    if (i + 2 < n) {
      const h = hashAt(i);
      let cand = head[h];
      let steps = 0;
      const maxLen = n - i < 258 ? n - i : 258;
      while (cand >= 0 && i - cand <= 32768 && steps < 64) {
        if (src[cand + bestLen] === src[i + bestLen] && src[cand] === src[i]) {
          let l = 0;
          while (l < maxLen && src[cand + l] === src[i + l]) l++;
          if (l > bestLen) {
            bestLen = l;
            bestDist = i - cand;
            if (l === maxLen) break;
          }
        }
        const p = prev[cand & 32767];
        if (p >= cand) break;
        cand = p;
        steps++;
      }
    }
    if (bestLen >= 3) {
      let li = 0;
      while (li < 28 && LEN_BASE[li + 1] <= bestLen) li++;
      const sym = 257 + li;
      out.write(LIT_CODE[sym], LIT_LEN[sym]);
      if (LEN_EXTRA[li] > 0) out.write(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      let di = 0;
      while (di < 29 && DIST_BASE[di + 1] <= bestDist) di++;
      out.write(DIST_CODE[di], 5);
      if (DIST_EXTRA[di] > 0) out.write(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      const end = i + bestLen;
      for (let k = i; k < end; k++) insert(k);
      i = end;
    } else {
      emitLit(src[i]);
      insert(i);
      i++;
    }
  }
  out.write(LIT_CODE[256], LIT_LEN[256]);
  const body = out.finish();
  const adler = adler32(src);
  const res = new Uint8Array(body.length + 4);
  res.set(body, 0);
  res[body.length] = (adler >>> 24) & 0xff;
  res[body.length + 1] = (adler >>> 16) & 0xff;
  res[body.length + 2] = (adler >>> 8) & 0xff;
  res[body.length + 3] = adler & 0xff;
  return res;
}

function pngChunk(out: number[], type: string, data: Uint8Array): void {
  const len = data.length;
  out.push((len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
  const start = out.length;
  for (let i = 0; i < 4; i++) out.push(type.charCodeAt(i));
  for (let i = 0; i < len; i++) out.push(data[i]);
  const bytes = new Uint8Array(out.length - start);
  for (let i = 0; i < bytes.length; i++) bytes[i] = out[start + i];
  const crc = crc32(bytes, 0, bytes.length);
  out.push((crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff);
}

const pngCache = new Map<string, Uint8Array>();

/** Deterministic RGBA PNG bytes for a procedural map (cached). */
export function getMapPng(kind: TextureKind, channel: MapChannel, size: MapSize): Uint8Array {
  const key = `${kind}:${channel}:${size}`;
  const hit = pngCache.get(key);
  if (hit) return hit;
  const pixels = getMapData(kind, channel, size);
  const stride = size * 4 + 1;
  const raw = new Uint8Array(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0;
    raw.set(pixels.subarray(y * size * 4, (y + 1) * size * 4), y * stride + 1);
  }
  const idat = deflateFixed(raw);
  const ihdr = new Uint8Array(13);
  ihdr[0] = (size >>> 24) & 0xff; ihdr[1] = (size >>> 16) & 0xff; ihdr[2] = (size >>> 8) & 0xff; ihdr[3] = size & 0xff;
  ihdr[4] = (size >>> 24) & 0xff; ihdr[5] = (size >>> 16) & 0xff; ihdr[6] = (size >>> 8) & 0xff; ihdr[7] = size & 0xff;
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const out: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  pngChunk(out, "IHDR", ihdr);
  pngChunk(out, "IDAT", idat);
  pngChunk(out, "IEND", new Uint8Array(0));
  const png = new Uint8Array(out);
  pngCache.set(key, png);
  return png;
}

/** Read PNG width/height and verify signature; used by diagnose/inspect. */
export function pngInfo(bytes: Uint8Array): { width: number; height: number; valid: boolean } {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  let valid = bytes.length >= 33;
  for (let i = 0; i < 8 && valid; i++) if (bytes[i] !== sig[i]) valid = false;
  if (!valid) return { width: 0, height: 0, valid: false };
  const u32 = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  return { width: u32(16), height: u32(20), valid: bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52 };
}

/** Encode raw RGBA pixels as a deterministic PNG with the pure-JS encoder. */
export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0 || !rgba || rgba.length !== width * height * 4) {
    throw new Error("encodeRgbaPng: expected width*height*4 RGBA bytes");
  }
  const stride = width * 4 + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }
  const idat = deflateFixed(raw);
  const ihdr = new Uint8Array(13);
  ihdr[0] = (width >>> 24) & 0xff; ihdr[1] = (width >>> 16) & 0xff; ihdr[2] = (width >>> 8) & 0xff; ihdr[3] = width & 0xff;
  ihdr[4] = (height >>> 24) & 0xff; ihdr[5] = (height >>> 16) & 0xff; ihdr[6] = (height >>> 8) & 0xff; ihdr[7] = height & 0xff;
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const out: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  pngChunk(out, "IHDR", ihdr);
  pngChunk(out, "IDAT", idat);
  pngChunk(out, "IEND", new Uint8Array(0));
  return new Uint8Array(out);
}

export { MAP_SIZES };
