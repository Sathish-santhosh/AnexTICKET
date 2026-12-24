import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash } from 'crypto';
import { AppException } from '../../common/exceptions/app-exception';
import { loadEnv } from '../../config/env.config';
import { sanitizeFileName, verifyFileMagicBytes } from './file-magic.util';
import { MALWARE_SCANNER, MalwareScanner } from './malware-scanner.provider';

export const PRESIGN_UPLOAD_TTL_SECONDS = 600; // 10 minutes
export const PRESIGN_DOWNLOAD_TTL_SECONDS = 300; // 5 minutes
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: S3Client | null = null;

  constructor(
    @Inject(MALWARE_SCANNER)
    private readonly malwareScanner: MalwareScanner,
  ) {}

  private getClient(): S3Client {
    if (this.client) return this.client;
    const env = loadEnv();
    this.client = new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE || Boolean(env.S3_ENDPOINT),
      ...(env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: env.AWS_ACCESS_KEY_ID,
              secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    });
    return this.client;
  }

  buildPartnerDocKey(partnerId: string, docId: string, originalName: string): string {
    return `partners/${partnerId}/docs/${docId}-${sanitizeFileName(originalName)}`;
  }

  buildStagingDocKey(stagingId: string, docId: string, originalName: string): string {
    return `staging/${stagingId}/${docId}-${sanitizeFileName(originalName)}`;
  }

  buildEngineerDocKey(partnerId: string, engineerId: string, docId: string, originalName: string): string {
    return `partners/${partnerId}/engineers/${engineerId}/${docId}-${sanitizeFileName(originalName)}`;
  }

  async createPresignedUploadPost(params: {
    bucket: string;
    s3Key: string;
    mimeType: string;
    maxBytes?: number;
  }): Promise<{ uploadUrl: string; fields: Record<string, string>; expiresInSeconds: number }> {
    const limit = Math.min(params.maxBytes ?? MAX_UPLOAD_BYTES, MAX_UPLOAD_BYTES);
    const { url, fields } = await createPresignedPost(this.getClient(), {
      Bucket: params.bucket,
      Key: params.s3Key,
      Expires: PRESIGN_UPLOAD_TTL_SECONDS,
      Fields: {
        'Content-Type': params.mimeType,
      },
      Conditions: [
        ['content-length-range', 1, limit],
        ['eq', '$Content-Type', params.mimeType],
      ],
    });

    return {
      uploadUrl: url,
      fields,
      expiresInSeconds: PRESIGN_UPLOAD_TTL_SECONDS,
    };
  }

  /**
   * Fetches uploaded bytes from S3, enforces magic-byte verification, computes SHA-256,
   * runs malware scan, and deletes invalid/quarantined objects immediately.
   */
  async verifyUploadedObject(params: {
    bucket: string;
    s3Key: string;
    declaredMime: string;
  }): Promise<{ scanStatus: 'CLEAN' | 'QUARANTINED'; sha256: string; sizeBytes: number }> {
    let buffer: Buffer;
    try {
      const res = await this.getClient().send(
        new GetObjectCommand({ Bucket: params.bucket, Key: params.s3Key }),
      );
      if (!res.Body) {
        throw new Error('Empty S3 response body');
      }
      const chunks: Uint8Array[] = [];
      for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
      buffer = Buffer.concat(chunks);
    } catch (err) {
      this.logger.warn(`Object fetch failed for ${params.s3Key}: ${(err as Error).message}`);
      throw new AppException(
        'UPLOAD_OBJECT_MISSING',
        'Uploaded file was not found in object storage. Please retry upload.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (buffer.length > MAX_UPLOAD_BYTES) {
      await this.deleteObjectQuietly(params.bucket, params.s3Key);
      throw new AppException('FILE_TOO_LARGE', 'File exceeds maximum 10 MB limit', HttpStatus.BAD_REQUEST);
    }

    const magic = verifyFileMagicBytes(buffer, params.declaredMime);
    if (!magic.valid) {
      await this.deleteObjectQuietly(params.bucket, params.s3Key);
      throw new AppException(
        'INVALID_FILE_SIGNATURE',
        magic.reason ?? 'File content does not match declared type',
        HttpStatus.BAD_REQUEST,
      );
    }

    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const scanStatus = await this.malwareScanner.scanBuffer(buffer, params.s3Key);
    if (scanStatus === 'QUARANTINED') {
      await this.deleteObjectQuietly(params.bucket, params.s3Key);
    }

    return {
      scanStatus,
      sha256,
      sizeBytes: buffer.length,
    };
  }

  async createPresignedDownloadUrl(params: {
    bucket: string;
    s3Key: string;
    downloadFileName: string;
  }): Promise<{ url: string; expiresInSeconds: number }> {
    const safeName = sanitizeFileName(params.downloadFileName);
    const url = await getSignedUrl(
      this.getClient(),
      new GetObjectCommand({
        Bucket: params.bucket,
        Key: params.s3Key,
        ResponseContentDisposition: `attachment; filename="${safeName}"`,
      }),
      { expiresIn: PRESIGN_DOWNLOAD_TTL_SECONDS },
    );
    return { url, expiresInSeconds: PRESIGN_DOWNLOAD_TTL_SECONDS };
  }

  /** Server-side upload (Phase 5 report exports). */
  async putObject(params: { bucket: string; s3Key: string; body: Buffer; contentType: string }): Promise<void> {
    await this.getClient().send(
      new PutObjectCommand({
        Bucket: params.bucket,
        Key: params.s3Key,
        Body: params.body,
        ContentType: params.contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
  }

  async copyObject(params: { bucket: string; sourceKey: string; destinationKey: string }): Promise<void> {
    await this.getClient().send(
      new CopyObjectCommand({
        Bucket: params.bucket,
        CopySource: `${params.bucket}/${params.sourceKey
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/')}`,
        Key: params.destinationKey,
      }),
    );
  }

  async deleteObjectQuietly(bucket: string, s3Key: string): Promise<void> {
    try {
      await this.getClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: s3Key }));
    } catch {
      // Best-effort cleanup
    }
  }
}
