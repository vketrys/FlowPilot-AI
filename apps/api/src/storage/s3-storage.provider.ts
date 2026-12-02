import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import {
  buildWorkspaceScopedStorageKey,
  HeadObjectResult,
  PresignedUploadParams,
  PresignedUploadResult,
  ScopedKeyParams,
  StorageProvider,
} from './storage.types';

@Injectable()
export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    this.bucket = process.env.S3_BUCKET || '';
    this.client = new S3Client({
      region: process.env.AWS_REGION || 'us-east-1',
    });
  }

  public buildScopedKey(params: ScopedKeyParams): string {
    return buildWorkspaceScopedStorageKey(params);
  }

  public async createPresignedUpload(
    params: PresignedUploadParams,
  ): Promise<PresignedUploadResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.storageKey,
      ContentType: params.contentType,
      ContentLength: params.sizeBytes,
    });

    const uploadUrl = await getSignedUrl(this.client, command, {
      expiresIn: expiresInSeconds,
    });

    return {
      uploadUrl,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    };
  }

  public async headObject(storageKey: string): Promise<HeadObjectResult> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
        }),
      );
      return {
        exists: true,
        contentLength: result.ContentLength,
      };
    } catch {
      return { exists: false };
    }
  }

  public async getObjectBytes(storageKey: string): Promise<Buffer> {
    const result = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );

    if (!result.Body) {
      throw new Error(`Empty object body for ${storageKey}`);
    }

    const bytes = await result.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
}
