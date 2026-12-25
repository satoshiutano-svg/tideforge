// 2K numbered contact sheet for reference photos: all photos in one 2048x2048
// PNG so an agent can inspect four references with a single vision input.

import { drawText, textWidth } from "./render.ts";
import type { DecodedImage } from "./jpeg.ts";

export const REF_SHEET_SIZE = 2048;
const BG: [number, number, number] = [17, 19, 24];
const BADGE_BG: [number, number, number] = [10, 12, 16];
const BADGE_BORDER: [number, number, number] = [240, 166, 60];

function fillRect(
  rgba: Uint8Array,
  sheetW: number,
  sheetH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: readonly [number, number, number],
): void {
  const ax = Math.max(0, Math.floor(x0));
  const ay = Math.max(0, Math.floor(y0));
  const bx = Math.min(sheetW, Math.ceil(x1));
  const by = Math.min(sheetH, Math.ceil(y1));
  for (let y = ay; y < by; y++) {
    let o = (y * sheetW + ax) * 4;
    for (let x = ax; x < bx; x++) {
      rgba[o] = color[0];
      rgba[o + 1] = color[1];
      rgba[o + 2] = color[2];
      rgba[o + 3] = 255;
      o += 4;
    }
  }
}

function isOpaque(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) return false;
  }
  return true;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Draw one source image bilinearly scaled to fit (letterboxed) inside rect. */
function drawFittedImage(
  dst: Uint8Array,
  sheetW: number,
  sheetH: number,
  src: DecodedImage,
  rect: Rect,
): void {
  const sw = src.width;
  const sh = src.height;
  if (sw < 1 || sh < 1) return;
  const scale = Math.min(rect.w / sw, rect.h / sh);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const ox = rect.x + Math.floor((rect.w - dw) / 2);
  const oy = rect.y + Math.floor((rect.h - dh) / 2);
  const s = src.rgba;

  // Precompute horizontal source mapping once per scaled image.
  const xOff0 = new Int32Array(dw);
  const xOffDelta = new Int32Array(dw);
  const xFrac = new Float64Array(dw);
  for (let dx = 0; dx < dw; dx++) {
    let sx = ((dx + 0.5) * sw) / dw - 0.5;
    if (sx < 0) sx = 0;
    else if (sx > sw - 1) sx = sw - 1;
    const x0 = sx | 0;
    const x1 = x0 < sw - 1 ? x0 + 1 : x0;
    xOff0[dx] = x0 * 4;
    xOffDelta[dx] = (x1 - x0) * 4;
    xFrac[dx] = sx - x0;
  }

  const opaque = isOpaque(s);
  const rowStride = sw * 4;
  for (let dy = 0; dy < dh; dy++) {
    let sy = ((dy + 0.5) * sh) / dh - 0.5;
    if (sy < 0) sy = 0;
    else if (sy > sh - 1) sy = sh - 1;
    const y0 = sy | 0;
    const y1 = y0 < sh - 1 ? y0 + 1 : y0;
    const fy = sy - y0;
    const row0 = y0 * rowStride;
    const row1 = y1 * rowStride;
    const outY = oy + dy;
    if (outY < 0 || outY >= sheetH) continue;
    for (let dx = 0; dx < dw; dx++) {
      const outX = ox + dx;
      if (outX < 0 || outX >= sheetW) continue;
      const fx = xFrac[dx];
      const a = row0 + xOff0[dx];
      const b = row1 + xOff0[dx];
      const ad = xOffDelta[dx];
      const o = (outY * sheetW + outX) * 4;
      if (opaque) {
        const r0 = s[a] + (s[a + ad] - s[a]) * fx;
        const r1 = s[b] + (s[b + ad] - s[b]) * fx;
        const g0 = s[a + 1] + (s[a + ad + 1] - s[a + 1]) * fx;
        const g1 = s[b + 1] + (s[b + ad + 1] - s[b + 1]) * fx;
        const b0 = s[a + 2] + (s[a + ad + 2] - s[a + 2]) * fx;
        const b1 = s[b + 2] + (s[b + ad + 2] - s[b + 2]) * fx;
        let r = r0 + (r1 - r0) * fy;
        let g = g0 + (g1 - g0) * fy;
        let bl = b0 + (b1 - b0) * fy;
        r = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
        g = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
        bl = bl < 0 ? 0 : bl > 255 ? 255 : Math.round(bl);
        dst[o] = r;
        dst[o + 1] = g;
        dst[o + 2] = bl;
        dst[o + 3] = 255;
      } else {
        // Interpolate premultiplied colour + alpha to avoid dark/light fringes.
        const a00 = s[a + 3];
        const a10 = s[a + ad + 3];
        const a01 = s[b + 3];
        const a11 = s[b + ad + 3];
        const w00 = (1 - fx) * (1 - fy) * (a00 / 255);
        const w10 = fx * (1 - fy) * (a10 / 255);
        const w01 = (1 - fx) * fy * (a01 / 255);
        const w11 = fx * fy * (a11 / 255);
        const alpha = w00 + w10 + w01 + w11;
        const inv = 1 - alpha;
        const r = s[a] * w00 + s[a + ad] * w10 + s[b] * w01 + s[b + ad] * w11 + BG[0] * inv;
        const g = s[a + 1] * w00 + s[a + ad + 1] * w10 + s[b + 1] * w01 + s[b + ad + 1] * w11 + BG[1] * inv;
        const bl = s[a + 2] * w00 + s[a + ad + 2] * w10 + s[b + 2] * w01 + s[b + ad + 2] * w11 + BG[2] * inv;
        dst[o] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
        dst[o + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
        dst[o + 2] = bl < 0 ? 0 : bl > 255 ? 255 : Math.round(bl);
        dst[o + 3] = 255;
      }
    }
  }
}

export interface RefSheetLayout {
  cols: number;
  rows: number;
}

/** Grid geometry for a given photo count (4 -> 2x2, 6 -> 3x2). */
export function refSheetLayout(count: number): RefSheetLayout {
  const cols = Math.ceil(Math.sqrt(Math.max(1, count)));
  return { cols, rows: Math.ceil(Math.max(1, count) / cols) };
}

/**
 * Compose 1..12 decoded photos into a numbered square contact sheet.
 * Tiles are ordered row-major, so label 1 is top-left, 4 is bottom-right for 4 photos.
 */
export function composeRefSheet(images: readonly DecodedImage[], size = REF_SHEET_SIZE): DecodedImage {
  if (images.length === 0) throw new Error("composeRefSheet: at least one image is required");
  if (images.length > 12) throw new Error("composeRefSheet: at most 12 images are supported");
  const W = size;
  const H = size;
  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = BG[0];
    rgba[i + 1] = BG[1];
    rgba[i + 2] = BG[2];
    rgba[i + 3] = 255;
  }
  const { cols, rows } = refSheetLayout(images.length);
  const inset = Math.max(4, Math.round(size / 256)); // dark gutter between tiles
  const badge = Math.max(56, Math.round(size / 22)); // number badge edge
  const border = Math.max(2, Math.round(badge / 24));
  const labelScale = badge / 16; // ~48px glyphs at a 2048px sheet

  for (let i = 0; i < images.length; i++) {
    const col = i % cols;
    const row = (i / cols) | 0;
    const x0 = Math.floor((col * W) / cols);
    const x1 = Math.floor(((col + 1) * W) / cols);
    const y0 = Math.floor((row * H) / rows);
    const y1 = Math.floor(((row + 1) * H) / rows);
    drawFittedImage(rgba, W, H, images[i], {
      x: x0 + inset,
      y: y0 + inset,
      w: x1 - x0 - inset * 2,
      h: y1 - y0 - inset * 2,
    });

    // Numbered badge overlaid at the cell's top-left.
    const label = String(i + 1);
    const bx = x0 + inset * 2;
    const by = y0 + inset * 2;
    fillRect(rgba, W, H, bx, by, bx + badge, by + badge, BADGE_BORDER);
    fillRect(
      rgba,
      W,
      H,
      bx + border,
      by + border,
      bx + badge - border,
      by + badge - border,
      BADGE_BG,
    );
    const tw = textWidth(label, labelScale);
    const capH = Math.round((46 * Math.round(labelScale * 8)) / 64);
    drawText(
      rgba,
      W,
      H,
      label,
      bx + Math.round((badge - tw) / 2),
      by + Math.round((badge - capH) / 2),
      { scale: labelScale, color: [255, 255, 255], shadow: [0, 0, 0] },
    );
  }
  return { width: W, height: H, rgba };
}
