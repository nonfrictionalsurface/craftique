import { AppError } from "./errors.js";

export const MAX_IMAGE_DIMENSION_PX = 6000;

export interface VerifiedImageMeta {
  format: "jpeg" | "png" | "webp" | "avif";
  width: number;
  height: number;
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let offset = 2;
  while (offset + 4 <= buf.length) {
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset]!;
    offset += 1;

    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2) return null;

    // Start Of Frame (SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15)
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (offset + 7 > buf.length) return null;
      return {
        height: buf.readUInt16BE(offset + 3),
        width: buf.readUInt16BE(offset + 5),
      };
    }
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  if (
    buf.length < 30 ||
    buf.subarray(0, 4).toString("ascii") !== "RIFF" ||
    buf.subarray(8, 12).toString("ascii") !== "WEBP"
  ) {
    return null;
  }
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X") {
    const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
    const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
    return { width, height };
  }
  if (chunk === "VP8L" && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunk === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  return null;
}

function parseAvifDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 16 || buf.subarray(4, 8).toString("ascii") !== "ftyp") {
    return null;
  }
  const majorBrand = buf.subarray(8, 12).toString("ascii");
  const validBrands = new Set(["avif", "avis", "mif1", "msf1"]);
  if (!validBrands.has(majorBrand)) {
    return null;
  }
  // Locate ISOBMFF `ispe` (Image Spatial Extents) FullBox inside the 4 KB header
  const ispeIdx = buf.indexOf(Buffer.from("ispe", "ascii"));
  if (ispeIdx === -1 || ispeIdx + 16 > buf.length) {
    return null;
  }
  return {
    width: buf.readUInt32BE(ispeIdx + 8),
    height: buf.readUInt32BE(ispeIdx + 12),
  };
}

/**
 * Validates exact compound binary magic bytes + pixel dimensions (<= 6000x6000)
 * from a 4 KB ranged R2 buffer (09 §5.2).
 */
export function verifyImageHeaderBuffer(buf: Buffer): VerifiedImageMeta {
  const checks: Array<{
    format: VerifiedImageMeta["format"];
    dims: { width: number; height: number } | null;
  }> = [
    { format: "png", dims: parsePngDimensions(buf) },
    { format: "jpeg", dims: parseJpegDimensions(buf) },
    { format: "webp", dims: parseWebpDimensions(buf) },
    { format: "avif", dims: parseAvifDimensions(buf) },
  ];

  for (const check of checks) {
    if (check.dims) {
      const { width, height } = check.dims;
      if (
        width <= 0 ||
        height <= 0 ||
        width > MAX_IMAGE_DIMENSION_PX ||
        height > MAX_IMAGE_DIMENSION_PX
      ) {
        throw new AppError(
          400,
          "INVALID_MEDIA_SIGNATURE",
          `Image dimensions (${width}x${height}) exceed maximum allowed ${MAX_IMAGE_DIMENSION_PX}x${MAX_IMAGE_DIMENSION_PX}px.`
        );
      }
      return { format: check.format, width, height };
    }
  }

  throw new AppError(
    400,
    "INVALID_MEDIA_SIGNATURE",
    "Uploaded object failed binary image signature verification."
  );
}