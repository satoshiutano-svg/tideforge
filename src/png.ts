// Zero-dependency PNG decoder: non-interlaced and Adam7, colour types 0/2/3/4/6,
// bit depths 1/2/4/8/16, tRNS transparency. Uses node:zlib inflateSync so the
// same code runs in Node and the tiny QuickJS host (native zlib shim).

import { inflateSync } from "node:zlib";
import type { DecodedImage } from "./jpeg.ts";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function u32(data: Uint8Array, p: number): number {
  return ((data[p] << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]) >>> 0;
}

function chunkType(data: Uint8Array, p: number): string {
  return String.fromCharCode(data[p], data[p + 1], data[p + 2], data[p + 3]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = p > a ? p - a : a - p;
  const pb = p > b ? p - b : b - p;
  const pc = p > c ? p - c : c - p;
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilterRows(
  raw: Uint8Array,
  offset: number,
  width: number,
  height: number,
  rowBytes: number,
  bpp: number,
): { rows: Uint8Array; next: number } {
  const rows = new Uint8Array(width * height === 0 ? 0 : rowBytes * height);
  const stride = rowBytes;
  let pos = offset;
  for (let y = 0; y < height; y++) {
    if (pos + 1 + rowBytes > raw.length) throw new Error("PNG: truncated image data");
    const filter = raw[pos++];
    const dst = y * stride;
    const prev = dst - stride;
    if (filter === 0) {
      rows.set(raw.subarray(pos, pos + rowBytes), dst);
    } else if (filter === 1) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? rows[dst + x - bpp] : 0;
        rows[dst + x] = (raw[pos + x] + left) & 255;
      }
    } else if (filter === 2) {
      for (let x = 0; x < rowBytes; x++) {
        const up = y > 0 ? rows[prev + x] : 0;
        rows[dst + x] = (raw[pos + x] + up) & 255;
      }
    } else if (filter === 3) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? rows[dst + x - bpp] : 0;
        const up = y > 0 ? rows[prev + x] : 0;
        rows[dst + x] = (raw[pos + x] + ((left + up) >> 1)) & 255;
      }
    } else if (filter === 4) {
      for (let x = 0; x < rowBytes; x++) {
        const left = x >= bpp ? rows[dst + x - bpp] : 0;
        const up = y > 0 ? rows[prev + x] : 0;
        const ul = x >= bpp && y > 0 ? rows[prev + x - bpp] : 0;
        rows[dst + x] = (raw[pos + x] + paeth(left, up, ul)) & 255;
      }
    } else {
      throw new Error(`PNG: bad filter type ${filter}`);
    }
    pos += rowBytes;
  }
  return { rows, next: pos };
}

interface Pass {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
}

const ADAM7: Pass[] = [
  { x0: 0, y0: 0, dx: 8, dy: 8 },
  { x0: 4, y0: 0, dx: 8, dy: 8 },
  { x0: 0, y0: 4, dx: 4, dy: 8 },
  { x0: 2, y0: 0, dx: 4, dy: 4 },
  { x0: 0, y0: 2, dx: 2, dy: 4 },
  { x0: 1, y0: 0, dx: 2, dy: 2 },
  { x0: 0, y0: 1, dx: 1, dy: 2 },
];

export function decodePng(data: Uint8Array): DecodedImage {
  const len = data.length;
  if (len < 8) throw new Error("PNG: file too small");
  for (let i = 0; i < 8; i++) {
    if (data[i] !== PNG_SIG[i]) throw new Error("PNG: bad signature");
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idatParts: Uint8Array[] = [];
  let idatTotal = 0;
  let pos = 8;
  let sawIhdr = false;
  let sawIend = false;
  while (pos + 12 <= len) {
    const clen = u32(data, pos);
    const type = chunkType(data, pos + 4);
    const start = pos + 8;
    const end = start + clen;
    if (end + 4 > len) throw new Error(`PNG: truncated ${type} chunk`);
    if (type === "IHDR") {
      if (clen !== 13) throw new Error("PNG: bad IHDR length");
      width = u32(data, start);
      height = u32(data, start + 4);
      bitDepth = data[start + 8];
      colorType = data[start + 9];
      const compression = data[start + 10];
      const filterMethod = data[start + 11];
      interlace = data[start + 12];
      if (width < 1 || height < 1) throw new Error("PNG: invalid dimensions");
      if (width * height > 64_000_000) throw new Error("PNG: image too large");
      if (compression !== 0 || filterMethod !== 0) throw new Error("PNG: unsupported compression/filter method");
      if (interlace !== 0 && interlace !== 1) throw new Error("PNG: bad interlace method");
      const allowed: Record<number, readonly number[]> = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      if (!allowed[colorType] || !allowed[colorType].includes(bitDepth)) {
        throw new Error(`PNG: unsupported colour type ${colorType} / bit depth ${bitDepth}`);
      }
      sawIhdr = true;
    } else if (type === "PLTE") {
      if (clen % 3 !== 0 || clen === 0) throw new Error("PNG: bad palette");
      palette = data.subarray(start, end);
    } else if (type === "tRNS") {
      trns = data.subarray(start, end);
    } else if (type === "IDAT") {
      if (!sawIhdr) throw new Error("PNG: IDAT before IHDR");
      idatParts.push(data.subarray(start, end));
      idatTotal += clen;
    } else if (type === "IEND") {
      sawIend = true;
      break;
    }
    pos = end + 4;
  }
  if (!sawIhdr) throw new Error("PNG: missing IHDR");
  if (idatTotal === 0) throw new Error("PNG: missing IDAT");
  if (colorType === 3 && !palette) throw new Error("PNG: missing PLTE for indexed image");
  if (!sawIend) {
    // Tolerate a missing IEND as long as the image data was complete.
  }

  const idat = new Uint8Array(idatTotal);
  {
    let off = 0;
    for (const part of idatParts) {
      idat.set(part, off);
      off += part.length;
    }
  }
  const inflated = inflateSync(idat);
  const raw = new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));
  const maxSample = (1 << bitDepth) - 1;
  const rgba = new Uint8Array(width * height * 4);
  const passes: Pass[] = interlace ? ADAM7 : [{ x0: 0, y0: 0, dx: 1, dy: 1 }];
  let offset = 0;

  const trnsGray = colorType === 0 && trns && trns.length >= 2 ? (trns[0] << 8) | trns[1] : -1;
  const trnsRgb =
    colorType === 2 && trns && trns.length >= 6
      ? [(trns[0] << 8) | trns[1], (trns[2] << 8) | trns[3], (trns[4] << 8) | trns[5]]
      : null;
  const paletteCount = palette ? palette.length / 3 : 0;

  for (const p of passes) {
    const pw = width > p.x0 ? Math.ceil((width - p.x0) / p.dx) : 0;
    const ph = height > p.y0 ? Math.ceil((height - p.y0) / p.dy) : 0;
    if (pw === 0 || ph === 0) continue;
    const rowBytes = Math.ceil((pw * channels * bitDepth) / 8);
    const { rows, next } = unfilterRows(raw, offset, pw, ph, rowBytes, bpp);
    offset = next;

    for (let y = 0; y < ph; y++) {
      const rowStart = y * rowBytes;
      const dy = p.y0 + y * p.dy;
      for (let x = 0; x < pw; x++) {
        const dx = p.x0 + x * p.dx;
        const o = (dy * width + dx) * 4;
        let sampleRaw = 0;
        // Extract raw sample(s) for the current pixel.
        if (bitDepth < 8) {
          const bitPos = x * bitDepth;
          const byte = rows[rowStart + (bitPos >> 3)];
          const shift = 8 - bitDepth - (bitPos & 7);
          sampleRaw = (byte >> shift) & maxSample;
        }
        if (colorType === 0) {
          let v: number;
          let raw16: number;
          if (bitDepth < 8) {
            raw16 = sampleRaw;
            v = bitDepth === 8 ? sampleRaw : Math.round((sampleRaw * 255) / maxSample);
          } else if (bitDepth === 8) {
            raw16 = rows[rowStart + x];
            v = raw16;
          } else {
            const q = rowStart + x * 2;
            raw16 = (rows[q] << 8) | rows[q + 1];
            v = rows[q];
          }
          rgba[o] = v;
          rgba[o + 1] = v;
          rgba[o + 2] = v;
          rgba[o + 3] = trnsGray >= 0 && raw16 === trnsGray ? 0 : 255;
        } else if (colorType === 2) {
          let r: number;
          let g: number;
          let b: number;
          let rawR = 0;
          let rawG = 0;
          let rawB = 0;
          if (bitDepth === 8) {
            const q = rowStart + x * 3;
            rawR = r = rows[q];
            rawG = g = rows[q + 1];
            rawB = b = rows[q + 2];
          } else {
            const q = rowStart + x * 6;
            rawR = (rows[q] << 8) | rows[q + 1];
            rawG = (rows[q + 2] << 8) | rows[q + 3];
            rawB = (rows[q + 4] << 8) | rows[q + 5];
            r = rows[q];
            g = rows[q + 2];
            b = rows[q + 4];
          }
          rgba[o] = r;
          rgba[o + 1] = g;
          rgba[o + 2] = b;
          rgba[o + 3] = trnsRgb && rawR === trnsRgb[0] && rawG === trnsRgb[1] && rawB === trnsRgb[2] ? 0 : 255;
        } else if (colorType === 3) {
          const idx = bitDepth < 8 ? sampleRaw : rows[rowStart + x];
          if (idx >= paletteCount) throw new Error("PNG: palette index out of range");
          rgba[o] = (palette as Uint8Array)[idx * 3];
          rgba[o + 1] = (palette as Uint8Array)[idx * 3 + 1];
          rgba[o + 2] = (palette as Uint8Array)[idx * 3 + 2];
          rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
        } else if (colorType === 4) {
          const q = rowStart + x * (bitDepth === 8 ? 2 : 4);
          const g = bitDepth === 8 ? rows[q] : rows[q];
          const a = bitDepth === 8 ? rows[q + 1] : rows[q + 2];
          rgba[o] = g;
          rgba[o + 1] = g;
          rgba[o + 2] = g;
          rgba[o + 3] = a;
        } else {
          const q = rowStart + x * (bitDepth === 8 ? 4 : 8);
          if (bitDepth === 8) {
            rgba[o] = rows[q];
            rgba[o + 1] = rows[q + 1];
            rgba[o + 2] = rows[q + 2];
            rgba[o + 3] = rows[q + 3];
          } else {
            rgba[o] = rows[q];
            rgba[o + 1] = rows[q + 2];
            rgba[o + 2] = rows[q + 4];
            rgba[o + 3] = rows[q + 6];
          }
        }
      }
    }
  }
  return { width, height, rgba };
}
