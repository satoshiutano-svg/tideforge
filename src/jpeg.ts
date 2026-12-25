// Zero-dependency JPEG decoder: baseline (SOF0/SOF1) + progressive (SOF2), 8-bit,
// grayscale or YCbCr/RGB, common chroma subsampling, restart markers and EXIF
// orientation. Outputs RGBA8. Runs identically in Node and the tiny QuickJS host.

export interface DecodedImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

// Zigzag scan index -> natural (row-major) 8x8 order.
const ZIGZAG = new Int32Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]);

// Separable 8-point IDCT basis: F(x,u) = 0.5 * C(u) * cos((2x+1)u*pi/16).
const IDCT = (() => {
  const m = new Float64Array(64);
  for (let x = 0; x < 8; x++) {
    for (let u = 0; u < 8; u++) {
      const cu = u === 0 ? Math.SQRT1_2 : 1;
      m[x * 8 + u] = 0.5 * cu * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
    }
  }
  return m;
})();

interface HuffTable {
  /** Fast 8-bit lookup: (codeLength << 8) | symbol, 0 = longer code. */
  lookup: Uint16Array;
  mincode: Int32Array;
  maxcode: Int32Array;
  valptr: Int32Array;
  huffval: Uint8Array;
}

interface JpegComponent {
  id: number;
  h: number;
  v: number;
  tq: number;
  /** Padded block grid (MCU aligned). */
  blocksW: number;
  blocksH: number;
  /** Actual encoded blocks for non-interleaved scans. */
  actualW: number;
  actualH: number;
  sampleW: number;
  sampleH: number;
  coeff: Int32Array;
  plane: Uint8Array;
  planeW: number;
  planeH: number;
}

interface Frame {
  width: number;
  height: number;
  maxH: number;
  maxV: number;
  mcusPerLine: number;
  mcusPerCol: number;
  components: JpegComponent[];
}

interface ScanComp {
  comp: JpegComponent;
  ci: number;
  dc: HuffTable | null;
  ac: HuffTable | null;
}

class BitReader {
  data: Uint8Array;
  len: number;
  pos: number;
  bitBuf = 0;
  bitCount = 0;

  constructor(data: Uint8Array, pos: number) {
    this.data = data;
    this.len = data.length;
    this.pos = pos;
  }

  fill(n: number): void {
    const data = this.data;
    const len = this.len;
    while (this.bitCount < n) {
      if (this.pos >= len) break;
      let b = data[this.pos];
      if (b === 0xff) {
        let q = this.pos + 1;
        while (q < len && data[q] === 0xff) q++;
        if (q >= len) {
          this.pos = len;
          break;
        }
        const m = data[q];
        if (m === 0x00) {
          this.pos = q + 1;
          b = 0xff;
        } else {
          break; // marker / restart: stop before it
        }
      } else {
        this.pos++;
      }
      this.bitBuf = (this.bitBuf << 8) | b;
      this.bitCount += 8;
    }
  }

  peek(n: number): number {
    this.fill(n);
    if (this.bitCount >= n) return (this.bitBuf >>> (this.bitCount - n)) & ((1 << n) - 1);
    if (this.bitCount <= 0) return 0;
    return (this.bitBuf & ((1 << this.bitCount) - 1)) << (n - this.bitCount);
  }

  consume(n: number): void {
    if (n > this.bitCount) throw new Error("JPEG: entropy stream overrun");
    this.bitCount -= n;
  }

  readBits(n: number): number {
    if (n === 0) return 0;
    const v = this.peek(n);
    this.consume(n);
    return v;
  }

  readBit(): number {
    return this.readBits(1);
  }

  /** Discard padding bits and consume the next RSTn marker. */
  restart(): void {
    this.bitBuf = 0;
    this.bitCount = 0;
    const data = this.data;
    const len = this.len;
    let p = this.pos;
    while (p + 1 < len) {
      if (data[p] === 0xff) {
        let q = p + 1;
        while (q < len && data[q] === 0xff) q++;
        if (q >= len) break;
        const m = data[q];
        if (m >= 0xd0 && m <= 0xd7) {
          this.pos = q + 1;
          return;
        }
        if (m !== 0x00) break;
        p = q + 1;
        continue;
      }
      p++;
    }
    throw new Error("JPEG: missing restart marker");
  }
}

function u16(data: Uint8Array, p: number): number {
  return (data[p] << 8) | data[p + 1];
}

function buildHuff(counts: Uint8Array, vals: Uint8Array): HuffTable {
  let total = 0;
  for (let i = 0; i < 16; i++) total += counts[i];
  if (total > 256 || vals.length < total) throw new Error("JPEG: bad Huffman table");
  const lookup = new Uint16Array(256);
  const mincode = new Int32Array(17);
  const maxcode = new Int32Array(17);
  const valptr = new Int32Array(17);
  maxcode.fill(-1);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    const count = counts[len - 1];
    if (count > 0) {
      valptr[len] = k;
      mincode[len] = code;
      maxcode[len] = code + count - 1;
      if (len <= 8) {
        const syms = vals;
        for (let i = 0; i < count; i++) {
          const sym = syms[k + i];
          const start = (code + i) << (8 - len);
          const end = start + (1 << (8 - len));
          const entry = (len << 8) | sym;
          for (let j = start; j < end; j++) lookup[j] = entry;
        }
      }
      k += count;
      if (code + count > 1 << len) throw new Error("JPEG: oversubscribed Huffman table");
    }
    code = (code + count) << 1;
  }
  return { lookup, mincode, maxcode, valptr, huffval: vals.slice(0, total) };
}

function decodeHuff(reader: BitReader, tbl: HuffTable): number {
  const bits = reader.peek(8);
  const entry = tbl.lookup[bits];
  if (entry !== 0) {
    reader.consume(entry >>> 8);
    return entry & 0xff;
  }
  let code = 0;
  for (let len = 1; len <= 16; len++) {
    code = (code << 1) | reader.readBit();
    const max = tbl.maxcode[len];
    if (max >= 0 && code >= tbl.mincode[len] && code <= max) {
      return tbl.huffval[tbl.valptr[len] + (code - tbl.mincode[len])];
    }
  }
  throw new Error("JPEG: bad Huffman code");
}

function receiveExtend(reader: BitReader, s: number): number {
  if (s === 0) return 0;
  if (s > 15) throw new Error("JPEG: coefficient category too large");
  const v = reader.readBits(s);
  return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
}

function findNextMarker(data: Uint8Array, from: number): number {
  const len = data.length;
  let q = from;
  while (q + 1 < len) {
    if (data[q] === 0xff) {
      let r = q + 1;
      while (r < len && data[r] === 0xff) r++;
      if (r >= len) return len;
      const m = data[r];
      if (m !== 0x00 && !(m >= 0xd0 && m <= 0xd7)) return q;
    }
    q++;
  }
  return len;
}

function decodeScan(
  data: Uint8Array,
  start: number,
  frame: Frame,
  scanComps: ScanComp[],
  ss: number,
  se: number,
  ah: number,
  al: number,
  progressive: boolean,
  ri: number,
): number {
  const reader = new BitReader(data, start);
  const single = scanComps.length === 1;
  const total = single
    ? scanComps[0].comp.actualW * scanComps[0].comp.actualH
    : frame.mcusPerLine * frame.mcusPerCol;
  const dcPred = new Int32Array(frame.components.length);
  let eobrun = 0;

  const refineExisting = (comp: JpegComponent, base: number, from: number, to: number): void => {
    const coeff = comp.coeff;
    const add = 1 << al;
    for (let k = from; k <= to; k++) {
      const ci = base + ZIGZAG[k];
      const c = coeff[ci];
      if (c !== 0 && reader.readBit()) coeff[ci] = c > 0 ? c + add : c - add;
    }
  };

  const decodeBlock = (comp: JpegComponent, blockIndex: number, sc: ScanComp): void => {
    const coeff = comp.coeff;
    const base = blockIndex * 64;
    if (!progressive) {
      const dcat = decodeHuff(reader, sc.dc as HuffTable);
      dcPred[sc.ci] += receiveExtend(reader, dcat);
      coeff[base] = dcPred[sc.ci];
      let k = 1;
      const ac = sc.ac as HuffTable;
      while (k < 64) {
        const rs = decodeHuff(reader, ac);
        const s = rs & 15;
        const r = rs >> 4;
        if (s === 0) {
          if (r === 15) {
            k += 16;
            continue;
          }
          break;
        }
        k += r;
        if (k > 63) throw new Error("JPEG: AC coefficient out of range");
        coeff[base + ZIGZAG[k]] = receiveExtend(reader, s);
        k++;
      }
      return;
    }

    if (ss === 0 && se === 0) {
      if (ah === 0) {
        const dcat = decodeHuff(reader, sc.dc as HuffTable);
        dcPred[sc.ci] += receiveExtend(reader, dcat);
        coeff[base] = dcPred[sc.ci] << al;
      } else if (reader.readBit()) {
        coeff[base] |= 1 << al;
      }
      return;
    }

    const ac = sc.ac as HuffTable;
    if (ah === 0) {
      // Progressive AC first scan: magnitude category s, shifted left by Al.
      if (eobrun > 0) {
        eobrun--;
        return;
      }
      let k = ss;
      while (k <= se) {
        const rs = decodeHuff(reader, ac);
        const s = rs & 15;
        const r = rs >> 4;
        if (s === 0) {
          if (r === 15) {
            k += 16;
            continue;
          }
          // End-of-band run: this block plus r extra bits of following blocks.
          eobrun = (1 << r) + (r > 0 ? reader.readBits(r) : 0) - 1;
          break;
        }
        k += r;
        if (k > se) throw new Error("JPEG: progressive AC coefficient out of range");
        coeff[base + ZIGZAG[k]] = receiveExtend(reader, s) << al;
        k++;
      }
      return;
    }

    // Progressive AC refinement scan.
    if (eobrun > 0) {
      refineExisting(comp, base, ss, se);
      eobrun--;
      return;
    }
    let k = ss;
    let eobBlock = false;
    while (k <= se) {
      const rs = decodeHuff(reader, ac);
      let r = rs >> 4;
      const s = rs & 15;
      let newSign = 0;
      if (s !== 0) {
        if (s !== 1) throw new Error("JPEG: bad progressive refinement symbol");
        newSign = reader.readBit() ? 1 : -1;
      } else if (r !== 15) {
        eobrun = (1 << r) + (r > 0 ? reader.readBits(r) : 0);
        eobBlock = true;
        break;
      } else {
        r = 15; // ZRL: skip 16 zero coefficients
      }
      let insertAt = -1;
      while (k <= se) {
        const ci = base + ZIGZAG[k];
        k++;
        const c = coeff[ci];
        if (c !== 0) {
          if (reader.readBit()) {
            const add = 1 << al;
            coeff[ci] = c > 0 ? c + add : c - add;
          }
        } else if (r === 0) {
          insertAt = ci;
          break;
        } else {
          r--;
        }
      }
      if (s !== 0) {
        if (insertAt < 0) throw new Error("JPEG: bad progressive refinement run");
        coeff[insertAt] = newSign * (1 << al);
      }
    }
    if (eobBlock) {
      refineExisting(comp, base, k, se);
      eobrun--;
    }
  };

  for (let m = 0; m < total; m++) {
    if (ri > 0 && m > 0 && m % ri === 0) {
      reader.restart();
      dcPred.fill(0);
      eobrun = 0;
    }
    if (single) {
      const sc = scanComps[0];
      const comp = sc.comp;
      const bx = m % comp.actualW;
      const by = (m / comp.actualW) | 0;
      decodeBlock(comp, by * comp.blocksW + bx, sc);
    } else {
      const mx = m % frame.mcusPerLine;
      const my = (m / frame.mcusPerLine) | 0;
      for (const sc of scanComps) {
        const comp = sc.comp;
        for (let vy = 0; vy < comp.v; vy++) {
          for (let hx = 0; hx < comp.h; hx++) {
            const bx = mx * comp.h + hx;
            const by = my * comp.v + vy;
            decodeBlock(comp, by * comp.blocksW + bx, sc);
          }
        }
      }
    }
  }
  return findNextMarker(data, reader.pos);
}

interface Sampler {
  comp: JpegComponent;
  fullRes: boolean;
  mapX0: Int32Array | null;
  mapX1: Int32Array | null;
  mapXF: Float64Array | null;
  xRatio: number;
  yRatio: number;
}

function makeSampler(comp: JpegComponent, maxH: number, maxV: number, width: number): Sampler {
  const fullRes = comp.h === maxH && comp.v === maxV;
  if (fullRes) return { comp, fullRes, mapX0: null, mapX1: null, mapXF: null, xRatio: 1, yRatio: 1 };
  const xRatio = comp.h / maxH;
  const yRatio = comp.v / maxV;
  const mapX0 = new Int32Array(width);
  const mapX1 = new Int32Array(width);
  const mapXF = new Float64Array(width);
  const maxX = comp.sampleW - 1;
  for (let x = 0; x < width; x++) {
    let sx = (x + 0.5) * xRatio - 0.5;
    if (sx < 0) sx = 0;
    else if (sx > maxX) sx = maxX;
    const x0 = sx | 0;
    const x1 = x0 < maxX ? x0 + 1 : maxX;
    mapX0[x] = x0;
    mapX1[x] = x1;
    mapXF[x] = sx - x0;
  }
  return { comp, fullRes, mapX0, mapX1, mapXF, xRatio, yRatio };
}

function sampleFull(s: Sampler, x: number, y: number): number {
  return s.comp.plane[y * s.comp.planeW + x];
}

function sampleRow(s: Sampler, y: number): [number, number, number, number] {
  // y0, y1, fy, unused
  const comp = s.comp;
  const maxY = comp.sampleH - 1;
  let sy = (y + 0.5) * s.yRatio - 0.5;
  if (sy < 0) sy = 0;
  else if (sy > maxY) sy = maxY;
  const y0 = sy | 0;
  const y1 = y0 < maxY ? y0 + 1 : maxY;
  return [y0, y1, sy - y0, 0];
}

function sampleBilinear(s: Sampler, x: number, y0: number, y1: number, fy: number): number {
  const comp = s.comp;
  const plane = comp.plane;
  const pw = comp.planeW;
  const x0 = (s.mapX0 as Int32Array)[x];
  const x1 = (s.mapX1 as Int32Array)[x];
  const fx = (s.mapXF as Float64Array)[x];
  const r0 = y0 * pw;
  const r1 = y1 * pw;
  const top = plane[r0 + x0] + (plane[r0 + x1] - plane[r0 + x0]) * fx;
  const bot = plane[r1 + x0] + (plane[r1 + x1] - plane[r1 + x0]) * fx;
  return top + (bot - top) * fy;
}

function parseExifOrientation(data: Uint8Array, start: number, end: number): number {
  // APP1 payload: "Exif\0\0" + TIFF header.
  if (end - start < 14) return 1;
  if (data[start] !== 0x45 || data[start + 1] !== 0x78 || data[start + 2] !== 0x69 || data[start + 3] !== 0x66) return 1;
  const tiff = start + 6;
  const little = data[tiff] === 0x49 && data[tiff + 1] === 0x49;
  const big = data[tiff] === 0x4d && data[tiff + 1] === 0x4d;
  if (!little && !big) return 1;
  const r16 = (p: number): number => (little ? data[p] | (data[p + 1] << 8) : (data[p] << 8) | data[p + 1]);
  const r32 = (p: number): number =>
    little
      ? (data[p] | (data[p + 1] << 8) | (data[p + 2] << 16) | (data[p + 3] << 24)) >>> 0
      : ((data[p] << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]) >>> 0;
  if (r16(tiff + 2) !== 42) return 1;
  const ifd = tiff + r32(tiff + 4);
  if (ifd + 2 > end) return 1;
  const count = r16(ifd);
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    if (e + 12 > end) break;
    if (r16(e) === 0x0112) {
      const type = r16(e + 2);
      const n = r32(e + 4);
      if (type === 3 && n >= 1) {
        const v = r16(e + 8);
        if (v >= 1 && v <= 8) return v;
      }
      return 1;
    }
  }
  return 1;
}

function applyOrientation(img: DecodedImage, orientation: number): DecodedImage {
  if (orientation <= 1 || orientation > 8) return img;
  const { width: w, height: h, rgba: src } = img;
  const swap = orientation >= 5;
  const dw = swap ? h : w;
  const dh = swap ? w : h;
  const dst = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let sx: number;
      let sy: number;
      switch (orientation) {
        case 2: sx = w - 1 - x; sy = y; break;
        case 3: sx = w - 1 - x; sy = h - 1 - y; break;
        case 4: sx = x; sy = h - 1 - y; break;
        case 5: sx = y; sy = x; break;
        case 6: sx = y; sy = h - 1 - x; break;
        case 7: sx = w - 1 - y; sy = h - 1 - x; break;
        default: sx = w - 1 - y; sy = x; break; // 8
      }
      const si = (sy * w + sx) * 4;
      const di = (y * dw + x) * 4;
      dst[di] = src[si];
      dst[di + 1] = src[si + 1];
      dst[di + 2] = src[si + 2];
      dst[di + 3] = 255;
    }
  }
  return { width: dw, height: dh, rgba: dst };
}

/** Decode a JPEG (baseline or progressive, 8-bit) into RGBA. */
export function decodeJpeg(data: Uint8Array): DecodedImage {
  const len = data.length;
  if (len < 4 || data[0] !== 0xff || data[1] !== 0xd8) throw new Error("JPEG: missing SOI");
  let pos = 2;
  let frame: Frame | null = null;
  let progressive = false;
  let ri = 0;
  let orientation = 1;
  let adobeTransform = -1;
  const quant: Array<Int32Array | null> = [null, null, null, null];
  const huffDC: Array<HuffTable | null> = [null, null, null, null];
  const huffAC: Array<HuffTable | null> = [null, null, null, null];

  while (pos + 1 < len) {
    // Find marker prefix; skip stray bytes.
    while (pos + 1 < len && !(data[pos] === 0xff && data[pos + 1] !== 0x00 && data[pos + 1] !== 0xff)) pos++;
    while (pos + 1 < len && data[pos] === 0xff && data[pos + 1] === 0xff) pos++;
    if (pos + 1 >= len || data[pos] !== 0xff) break;
    const marker = data[pos + 1];
    pos += 2;
    if (marker === 0xd9) break; // EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd8) continue;
    if (pos + 2 > len) break;
    const segLen = u16(data, pos);
    if (segLen < 2 || pos + segLen > len) throw new Error("JPEG: bad segment length");
    const start = pos + 2;
    const end = pos + segLen;

    if (marker === 0xdb) {
      // DQT
      let p = start;
      while (p < end) {
        const pq = data[p] >> 4;
        const tq = data[p] & 15;
        p++;
        if (tq > 3) throw new Error("JPEG: bad quant table id");
        const t = new Int32Array(64);
        for (let i = 0; i < 64; i++) {
          if (pq === 0) t[ZIGZAG[i]] = data[p++];
          else {
            t[ZIGZAG[i]] = u16(data, p);
            p += 2;
          }
        }
        quant[tq] = t;
      }
    } else if (marker === 0xc4) {
      // DHT
      let p = start;
      while (p < end) {
        const tc = data[p] >> 4;
        const th = data[p] & 15;
        p++;
        if (th > 3) throw new Error("JPEG: bad Huffman table id");
        const counts = data.subarray(p, p + 16);
        p += 16;
        let total = 0;
        for (let i = 0; i < 16; i++) total += counts[i];
        if (p + total > end) throw new Error("JPEG: bad Huffman table");
        const vals = data.subarray(p, p + total);
        p += total;
        const tbl = buildHuff(counts, vals);
        if (tc === 0) huffDC[th] = tbl;
        else if (tc === 1) huffAC[th] = tbl;
        else throw new Error("JPEG: bad Huffman table class");
      }
    } else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      // SOF
      const precision = data[start];
      const height = u16(data, start + 1);
      const width = u16(data, start + 3);
      const nc = data[start + 5];
      if (precision !== 8) throw new Error(`JPEG: unsupported precision ${precision}`);
      if (nc !== 1 && nc !== 3) throw new Error(`JPEG: unsupported component count ${nc}`);
      if (width < 1 || height < 1) throw new Error("JPEG: invalid dimensions");
      if (width * height > 40_000_000) throw new Error("JPEG: image too large");
      const raw: Array<{ id: number; h: number; v: number; tq: number }> = [];
      let p = start + 6;
      let maxH = 1;
      let maxV = 1;
      for (let i = 0; i < nc; i++) {
        const id = data[p++];
        const hv = data[p++];
        const tq = data[p++];
        const h = hv >> 4;
        const v = hv & 15;
        if (h < 1 || h > 4 || v < 1 || v > 4 || tq > 3) throw new Error("JPEG: bad frame component");
        if (h > maxH) maxH = h;
        if (v > maxV) maxV = v;
        raw.push({ id, h, v, tq });
      }
      const mcusPerLine = Math.ceil(width / (8 * maxH));
      const mcusPerCol = Math.ceil(height / (8 * maxV));
      const components: JpegComponent[] = [];
      for (const r of raw) {
        const blocksW = mcusPerLine * r.h;
        const blocksH = mcusPerCol * r.v;
        const actualW = Math.ceil((width * r.h) / (8 * maxH));
        const actualH = Math.ceil((height * r.v) / (8 * maxV));
        components.push({
          id: r.id,
          h: r.h,
          v: r.v,
          tq: r.tq,
          blocksW,
          blocksH,
          actualW,
          actualH,
          sampleW: Math.ceil((width * r.h) / maxH),
          sampleH: Math.ceil((height * r.v) / maxV),
          coeff: new Int32Array(blocksW * blocksH * 64),
          plane: new Uint8Array(0),
          planeW: blocksW * 8,
          planeH: blocksH * 8,
        });
      }
      frame = { width, height, maxH, maxV, mcusPerLine, mcusPerCol, components };
      progressive = marker === 0xc2;
    } else if (marker === 0xdd) {
      ri = u16(data, start);
    } else if (marker === 0xe1) {
      const o = parseExifOrientation(data, start, end);
      if (o > 1) orientation = o;
    } else if (marker === 0xee) {
      if (end - start >= 12 && data[start] === 0x41 && data[start + 1] === 0x64 && data[start + 2] === 0x6f && data[start + 3] === 0x62 && data[start + 4] === 0x65) {
        adobeTransform = data[start + 11];
      }
    } else if (marker === 0xda) {
      // SOS
      if (!frame) throw new Error("JPEG: scan before frame");
      const ns = data[start];
      let p = start + 1;
      const rawScan: Array<{ id: number; td: number; ta: number }> = [];
      for (let i = 0; i < ns; i++) {
        const id = data[p++];
        const tas = data[p++];
        rawScan.push({ id, td: tas >> 4, ta: tas & 15 });
      }
      const ss = data[p++];
      const se = data[p++];
      const ahal = data[p++];
      const ah = ahal >> 4;
      const al = ahal & 15;
      if (!progressive && (ss !== 0 || se !== 63 || ah !== 0 || al !== 0)) throw new Error("JPEG: bad baseline scan");
      const scanComps: ScanComp[] = [];
      for (const rs of rawScan) {
        const ci = frame.components.findIndex((c) => c.id === rs.id);
        if (ci < 0) throw new Error("JPEG: scan component not in frame");
        const dc = huffDC[rs.td];
        const ac = huffAC[rs.ta];
        if (!dc && !ac) throw new Error("JPEG: scan references missing Huffman table");
        scanComps.push({ comp: frame.components[ci], ci, dc, ac });
      }
      const next = decodeScan(data, end, frame, scanComps, ss, se, ah, al, progressive, ri);
      pos = next;
      continue;
    }
    pos = end;
  }

  if (!frame) throw new Error("JPEG: no frame found");
  const { width, height, maxH, maxV, components } = frame;

  // Dequantize + IDCT each component into its sample plane.
  const tmp = new Float64Array(64);
  const blk = new Float64Array(64);
  for (const comp of components) {
    const qt = quant[comp.tq];
    if (!qt) throw new Error("JPEG: missing quantization table");
    const coeff = comp.coeff;
    const plane = new Uint8Array(comp.planeW * comp.planeH);
    comp.plane = plane;
    const pw = comp.planeW;
    for (let by = 0; by < comp.blocksH; by++) {
      for (let bx = 0; bx < comp.blocksW; bx++) {
        const off = (by * comp.blocksW + bx) * 64;
        let any = false;
        for (let i = 0; i < 64; i++) {
          const v = coeff[off + i] * qt[i];
          blk[i] = v;
          if (i > 0 && v !== 0) any = true;
        }
        const dstBase = by * 8 * pw + bx * 8;
        if (!any) {
          let v = Math.round(blk[0] / 8) + 128;
          v = v < 0 ? 0 : v > 255 ? 255 : v;
          for (let yy = 0; yy < 8; yy++) {
            const row = dstBase + yy * pw;
            for (let xx = 0; xx < 8; xx++) plane[row + xx] = v;
          }
          continue;
        }
        for (let yy = 0; yy < 8; yy++) {
          const rs = yy * 8;
          for (let x = 0; x < 8; x++) {
            let sum = 0;
            const mb = x * 8;
            for (let u = 0; u < 8; u++) sum += IDCT[mb + u] * blk[rs + u];
            tmp[rs + x] = sum;
          }
        }
        for (let x = 0; x < 8; x++) {
          for (let y = 0; y < 8; y++) {
            let sum = 0;
            const mb = y * 8;
            for (let v = 0; v < 8; v++) sum += IDCT[mb + v] * tmp[v * 8 + x];
            let val = Math.round(sum) + 128;
            if (val < 0) val = 0;
            else if (val > 255) val = 255;
            plane[dstBase + y * pw + x] = val;
          }
        }
      }
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  if (components.length === 1) {
    const c = components[0];
    const plane = c.plane;
    const pw = c.planeW;
    for (let y = 0; y < height; y++) {
      const row = y * pw;
      for (let x = 0; x < width; x++) {
        const v = plane[row + x];
        const o = (y * width + x) * 4;
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
    }
    return applyOrientation({ width, height, rgba }, orientation);
  }

  const rgbMode =
    adobeTransform === 0 ||
    (components[0].id === 0x52 && components[1].id === 0x47 && components[2].id === 0x42);
  const s0 = makeSampler(components[0], maxH, maxV, width);
  const s1 = makeSampler(components[1], maxH, maxV, width);
  const s2 = makeSampler(components[2], maxH, maxV, width);
  // For each component precompute row sample mapping per y on the fly.
  const rowMaps: Array<[number, number, number]> = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let y = 0; y < height; y++) {
    for (let ci = 0; ci < 3; ci++) {
      const s = ci === 0 ? s0 : ci === 1 ? s1 : s2;
      if (s.fullRes) {
        const yy = Math.min(y, s.comp.sampleH - 1);
        rowMaps[ci] = [yy, yy, 0];
      } else {
        const m = sampleRow(s, y);
        rowMaps[ci] = [m[0], m[1], m[2]];
      }
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      let v0: number;
      let v1: number;
      let v2: number;
      const m0 = rowMaps[0];
      v0 = s0.fullRes ? sampleFull(s0, x, m0[0]) : sampleBilinear(s0, x, m0[0], m0[1], m0[2]);
      const m1 = rowMaps[1];
      v1 = s1.fullRes ? sampleFull(s1, x, m1[0]) : sampleBilinear(s1, x, m1[0], m1[1], m1[2]);
      const m2 = rowMaps[2];
      v2 = s2.fullRes ? sampleFull(s2, x, m2[0]) : sampleBilinear(s2, x, m2[0], m2[1], m2[2]);
      let r: number;
      let g: number;
      let b: number;
      if (rgbMode) {
        r = v0;
        g = v1;
        b = v2;
      } else {
        const cb = v1 - 128;
        const cr = v2 - 128;
        r = v0 + 1.402 * cr;
        g = v0 - 0.344136 * cb - 0.714136 * cr;
        b = v0 + 1.772 * cb;
      }
      r = Math.round(r);
      g = Math.round(g);
      b = Math.round(b);
      rgba[o] = r < 0 ? 0 : r > 255 ? 255 : r;
      rgba[o + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      rgba[o + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
      rgba[o + 3] = 255;
    }
  }
  return applyOrientation({ width, height, rgba }, orientation);
}
