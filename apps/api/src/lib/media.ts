import crypto from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { AppEnv } from "../config/env.js";
import { AppError } from "./errors.js";

const MAX_IMAGE_DIM = 6000;
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export interface PresignResult {
  uploadUrl: string;
  objectKey: string;
  previewUrl: string;
  expiresInSeconds: number;
}

export interface R2ListedObject {
  key: string;
  lastModified: Date;
}

export interface R2StorageAdapter {
  presignPut(params: {
    folder: "products" | "portfolio" | "popups";
    contentType: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
    sizeBytes: number;
  }): Promise<PresignResult>;
  getRangeBytes(objectKey: string, maxBytes: number): Promise<Uint8Array | null>;
  deleteObject(objectKey: string): Promise<void>;
  listObjects(prefix?: string): Promise<R2ListedObject[]>;
}

export interface DetectedImageInfo {
  format: "jpeg" | "png" | "webp" | "avif";
  width: number;
  height: number;
}

function readUInt16BE(buf: Uint8Array, offset: number): number {
  return ((buf[offset] ?? 0) << 8) | (buf[offset + 1] ?? 0);
}

function readUInt16LE(buf: Uint8Array, offset: number): number {
  return (buf[offset] ?? 0) | ((buf[offset + 1] ?? 0) << 8);
}

function readUInt24LE(buf: Uint8Array, offset: number): number {
  return (buf[offset] ?? 0) | ((buf[offset + 1] ?? 0) << 8) | ((buf[offset + 2] ?? 0) << 16);
}

function readUInt32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] ?? 0) * 0x1000000) +
    (((buf[offset + 1] ?? 0) << 16) |
      ((buf[offset + 2] ?? 0) << 8) |
      (buf[offset + 3] ?? 0))
  );
}

function asciiAt(buf: Uint8Array, offset: number, length: number): string {
  return Buffer.from(buf.subarray(offset, offset + length)).toString("ascii");
}

function parsePngDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (asciiAt(buf, 12, 4) !== "IHDR") return null;
  return {
    width: readUInt32BE(buf, 16),
    height: readUInt32BE(buf, 20),
  };
}

function parseJpegDimensions(buf: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset]!;
    offset += 1;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = readUInt16BE(buf, offset);
    if (segLen < 2) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 < buf.length) {
      const height = readUInt16BE(buf, offset + 3);
      const width = readUInt16BE(buf, offset + 5);
      return { width, height };
    }
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  const chunk = asciiAt(buf, 12, 4);
  if (chunk === "VP8X") {
    const width = readUInt24LE(buf, 24) + 1;
    const height = readUInt24LE(buf, 27) + 1;
    return { width, height };
  }
  if (chunk === "VP8 " && buf.length >= 30) {
    const width = readUInt16LE(buf, 26) & 0x3fff;
    const height = readUInt16LE(buf, 28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    const bits =
      (buf[21] ?? 0) |
      ((buf[22] ?? 0) << 8) |
      ((buf[23] ?? 0) << 16) |
      ((buf[24] ?? 0) << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

function parseAvifDimensions(buf: Uint8Array): { width: number; height: number } | null {
  // Scan ISO BMFF header for 'ispe' (Image Spatial Extents) box inside first 4 KB
  for (let i = 0; i + 16 <= buf.length; i++) {
    if (
      buf[i] === 0x69 && // 'i'
      buf[i + 1] === 0x73 && // 's'
      buf[i + 2] === 0x70 && // 'p'
      buf[i + 3] === 0x65 // 'e'
    ) {
      const width = readUInt32BE(buf, i + 8);
      const height = readUInt32BE(buf, i + 12);
      return { width, height };
    }
  }
  return null;
}

/**
 * Pure binary verification of compound magic bytes and pixel dimensions (<= 6000x6000)
 * using strictly the first 4 KB (09 §5.2).
 */
export function inspectImageHeader(buf: Uint8Array): DetectedImageInfo | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const dims = parsePngDimensions(buf);
    if (!dims || dims.width < 1 || dims.height < 1 || dims.width > MAX_IMAGE_DIM || dims.height > MAX_IMAGE_DIM) {
      return null;
    }
    return { format: "png", ...dims };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const dims = parseJpegDimensions(buf);
    if (!dims || dims.width < 1 || dims.height < 1 || dims.width > MAX_IMAGE_DIM || dims.height > MAX_IMAGE_DIM) {
      return null;
    }
    return { format: "jpeg", ...dims };
  }

  // WebP: RIFF at 0 + WEBP at 8
  if (asciiAt(buf, 0, 4) === "RIFF" && asciiAt(buf, 8, 4) === "WEBP") {
    const dims = parseWebpDimensions(buf);
    if (!dims || dims.width < 1 || dims.height < 1 || dims.width > MAX_IMAGE_DIM || dims.height > MAX_IMAGE_DIM) {
      return null;
    }
    return { format: "webp", ...dims };
  }

  // AVIF: ftyp at 4 + brand in {avif, avis, mif1}
  if (asciiAt(buf, 4, 4) === "ftyp") {
    const brand = asciiAt(buf, 8, 4);
    if (brand === "avif" || brand === "avis" || brand === "mif1") {
      const dims = parseAvifDimensions(buf);
      if (!dims || dims.width < 1 || dims.height < 1 || dims.width > MAX_IMAGE_DIM || dims.height > MAX_IMAGE_DIM) {
        return null;
      }
      return { format: "avif", ...dims };
    }
  }

  return null;
}

export async function verifyUploadedR2Image(
  r2: R2StorageAdapter,
  objectKey: string
): Promise<DetectedImageInfo> {
  const bytes = await r2.getRangeBytes(objectKey, 4100);
  if (!bytes) {
    throw new AppError(400, "INVALID_MEDIA_SIGNATURE", `Uploaded media object not found: ${objectKey}`);
  }
  const detected = inspectImageHeader(bytes);
  if (!detected) {
    await r2.deleteObject(objectKey);
    throw new AppError(
      400,
      "INVALID_MEDIA_SIGNATURE",
      "Media failed magic-byte or 6000x6000 dimension verification and was purged."
    );
  }
  return detected;
}

export class S3R2StorageAdapter implements R2StorageAdapter {
  private readonly client: S3Client | null;
  private readonly bucket: string;

  constructor(private readonly env: AppEnv) {
    const endpoint = process.env.R2_ENDPOINT;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    this.bucket = process.env.R2_BUCKET_NAME ?? "craftique-media-dev";

    this.client =
      endpoint && accessKeyId && secretAccessKey
        ? new S3Client({
            region: "auto",
            endpoint,
            credentials: { accessKeyId, secretAccessKey },
          })
        : null;
  }

  async presignPut(params: {
    folder: "products" | "portfolio" | "popups";
    contentType: "image/jpeg" | "image/png" | "image/webp" | "image/avif";
    sizeBytes: number;
  }): Promise<PresignResult> {
    const ext = EXT_BY_MIME[params.contentType];
    if (!ext) {
      throw new AppError(400, "VALIDATION_ERROR", "Unsupported image content type.");
    }
    const objectKey = `${params.folder}/${crypto.randomUUID()}.${ext}`;
    const previewUrl = `${this.env.CDN_BASE_URL}/${objectKey}`;

    if (!this.client) {
      return {
        uploadUrl: `https://r2-unconfigured.local/${this.bucket}/${objectKey}`,
        objectKey,
        previewUrl,
        expiresInSeconds: 300,
      };
    }

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ContentType: params.contentType,
      ContentLength: params.sizeBytes,
    });
    const uploadUrl = await getSignedUrl(this.client, command, { expiresIn: 300 });
    return { uploadUrl, objectKey, previewUrl, expiresInSeconds: 300 };
  }

  async getRangeBytes(objectKey: string, maxBytes: number): Promise<Uint8Array | null> {
    if (!this.client) return null;
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          Range: `bytes=0-${Math.max(0, maxBytes - 1)}`,
        })
      );
      if (!res.Body) return null;
      return await res.Body.transformToByteArray();
    } catch {
      return null;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    if (!this.client) return;
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey })
    );
  }

  async listObjects(prefix?: string): Promise<R2ListedObject[]> {
    if (!this.client) return [];
    const out: R2ListedObject[] = [];
    let continuationToken: string | undefined;
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key && obj.LastModified) {
          out.push({ key: obj.Key, lastModified: obj.LastModified });
        }
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);
    return out;
  }
}