// Unified image detection + decode wrapper for reference photos.
// Only pure-TS formats (JPEG, PNG) are decodable in both Node and the tiny binary.

import { decodeJpeg, type DecodedImage } from "./jpeg.ts";
import { decodePng } from "./png.ts";

export type ImageFormat = "jpeg" | "png" | "webp" | "gif" | "avif";

export interface DecodedInputImage extends DecodedImage {
  format: "jpeg" | "png";
  ext: "jpg" | "png";
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
  const n = bytes.length;
  if (n >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (
    n >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    n >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  if (n >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return "gif";
  }
  if (n >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === "avif" || brand === "avis") return "avif";
  }
  return null;
}

/** Detect + decode a JPEG or PNG image into RGBA8. */
export function decodeImage(bytes: Uint8Array): DecodedInputImage {
  const format = detectImageFormat(bytes);
  if (format === "jpeg") return { format, ext: "jpg", ...decodeJpeg(bytes) };
  if (format === "png") return { format, ext: "png", ...decodePng(bytes) };
  if (format) throw new Error(`unsupported image format: ${format} (need JPEG or PNG)`);
  throw new Error("unrecognized image format (need JPEG or PNG)");
}
