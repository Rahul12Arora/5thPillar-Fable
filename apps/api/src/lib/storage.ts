import { S3Client, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env, isTest } from '../config/env.js';

/**
 * Storage port (§4: no local file storage — all media on S3-compatible
 * storage). MinIO locally, S3 in production, in-memory in tests.
 */
export interface StoragePort {
  presignPut(key: string, mime: string): Promise<string>;
  head(key: string): Promise<{ bytes: number; mime: string } | null>;
  getBytes(key: string, firstBytes?: number): Promise<Buffer>;
  put(key: string, body: Buffer, mime: string): Promise<void>;
}

class S3Storage implements StoragePort {
  private readonly client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    forcePathStyle: true, // required for MinIO
  });

  async presignPut(key: string, mime: string): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, ContentType: mime }),
      { expiresIn: 600 },
    );
  }

  async head(key: string): Promise<{ bytes: number; mime: string } | null> {
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      return { bytes: res.ContentLength ?? 0, mime: res.ContentType ?? 'application/octet-stream' };
    } catch {
      return null;
    }
  }

  async getBytes(key: string, firstBytes?: number): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Range: firstBytes ? `bytes=0-${firstBytes - 1}` : undefined,
      }),
    );
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async put(key: string, body: Buffer, mime: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: mime }),
    );
  }
}

/** In-memory storage for hermetic tests. */
export class MemoryStorage implements StoragePort {
  readonly objects = new Map<string, { body: Buffer; mime: string }>();

  async presignPut(key: string, mime: string): Promise<string> {
    return `memory://put/${key}?mime=${encodeURIComponent(mime)}`;
  }

  async head(key: string): Promise<{ bytes: number; mime: string } | null> {
    const obj = this.objects.get(key);
    return obj ? { bytes: obj.body.length, mime: obj.mime } : null;
  }

  async getBytes(key: string, firstBytes?: number): Promise<Buffer> {
    const obj = this.objects.get(key);
    if (!obj) throw new Error(`memory storage: no object at ${key}`);
    return firstBytes ? obj.body.subarray(0, firstBytes) : obj.body;
  }

  async put(key: string, body: Buffer, mime: string): Promise<void> {
    this.objects.set(key, { body, mime });
  }
}

export const memoryStorage = new MemoryStorage();
let s3: S3Storage | null = null;

export function getStorage(): StoragePort {
  if (isTest) return memoryStorage;
  if (!s3) s3 = new S3Storage();
  return s3;
}
