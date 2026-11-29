import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { AppError } from "./errors.js";
import { verifyImageHeaderBuffer, type VerifiedImageMeta } from "./media-validation.js";

export interface PresignPutInput {
  objectKey: string;
  contentType: string;
  sizeBytes: number;
  expiresInSeconds: number;
}

export interface R2StorageAdapter {
  presignPut(input: PresignPutInput): Promise<{ uploadUrl: string }>;
  getRange(objectKey: string, startByte: number, endByte: number): Promise<Buffer | null>;
  deleteObject(objectKey: string): Promise<void>;
  listObjects(prefix?: string): Promise<Array<{ key: string; lastModified: Date }>>;
}

export class AwsS3R2StorageAdapter implements R2StorageAdapter {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(params: {
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
  }) {
    this.bucket = params.bucket;
    this.s3 = new S3Client({
      region: "auto",
      endpoint: params.endpoint,
      credentials: {
        accessKeyId: params.accessKeyId,
        secretAccessKey: params.secretAccessKey,
      },
    });
  }

  async presignPut(input: PresignPutInput): Promise<{ uploadUrl: string }> {
    const cmd = new PutObjectCommand({
      Bucket: this.bucket,
      Key: input.objectKey,
      ContentType: input.contentType,
      ContentLength: input.sizeBytes,
    });
    const uploadUrl = await getSignedUrl(this.s3, cmd, {
      expiresIn: input.expiresInSeconds,
    });
    return { uploadUrl };
  }

  async getRange(
    objectKey: string,
    startByte: number,
    endByte: number
  ): Promise<Buffer | null> {
    try {
      const out = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          Range: `bytes=${startByte}-${endByte}`,
        })
      );
      if (!out.Body) return null;
      const bytes = await out.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch {
      return null;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      })
    );
  }

  async listObjects(
    prefix?: string
  ): Promise<Array<{ key: string; lastModified: Date }>> {
    const items: Array<{ key: string; lastModified: Date }> = [];
    let continuationToken: string | undefined;
    do {
      const out = await this.s3.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        })
      );
      for (const obj of out.Contents ?? []) {
        if (obj.Key && obj.LastModified) {
          items.push({ key: obj.Key, lastModified: obj.LastModified });
        }
      }
      continuationToken = out.NextContinuationToken;
    } while (continuationToken);
    return items;
  }
}

export class InMemoryR2StorageAdapter implements R2StorageAdapter {
  public readonly objects = new Map<
    string,
    { body: Buffer; contentType: string; lastModified: Date }
  >();

  putForTest(key: string, body: Buffer, contentType = "image/png", lastModified = new Date()): void {
    this.objects.set(key, { body, contentType, lastModified });
  }

  async presignPut(input: PresignPutInput): Promise<{ uploadUrl: string }> {
    return {
      uploadUrl: `https://r2-dev.craftique.local/${input.objectKey}?X-Amz-Expires=${input.expiresInSeconds}&content-length=${input.sizeBytes}&content-type=${encodeURIComponent(input.contentType)}`,
    };
  }

  async getRange(
    objectKey: string,
    startByte: number,
    endByte: number
  ): Promise<Buffer | null> {
    const item = this.objects.get(objectKey);
    if (!item) return null;
    return item.body.subarray(startByte, endByte + 1);
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }

  async listObjects(
    prefix?: string
  ): Promise<Array<{ key: string; lastModified: Date }>> {
    const out: Array<{ key: string; lastModified: Date }> = [];
    for (const [key, val] of this.objects.entries()) {
      if (!prefix || key.startsWith(prefix)) {
        out.push({ key, lastModified: val.lastModified });
      }
    }
    return out;
  }
}

/**
 * Fetches ONLY bytes 0..4099 (4 KB RAM cap) from R2, validates exact compound magic bytes
 * and <= 6000x6000 dimensions, and immediately purges spoofed/oversized files from R2 (09 §5.2).
 */
export async function verifyR2ImageOrPurge(
  r2: R2StorageAdapter,
  objectKey: string
): Promise<VerifiedImageMeta> {
  const headBuf = await r2.getRange(objectKey, 0, 4099);
  if (!headBuf || headBuf.length === 0) {
    throw new AppError(
      400,
      "INVALID_MEDIA_SIGNATURE",
      `Uploaded media object '${objectKey}' not found in R2 storage.`
    );
  }
  try {
    return verifyImageHeaderBuffer(headBuf);
  } catch (err) {
    await r2.deleteObject(objectKey);
    throw err;
  }
}