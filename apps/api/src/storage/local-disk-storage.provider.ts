import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { MAX_DOCUMENT_SIZE_BYTES } from '@flowpilot/contracts';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import {
  buildWorkspaceScopedStorageKey,
  HeadObjectResult,
  PresignedUploadParams,
  PresignedUploadResult,
  ScopedKeyParams,
  StorageProvider,
} from './storage.types';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

@Injectable()
export class LocalDiskStorageProvider implements StorageProvider {
  private readonly rootDir: string;

  constructor() {
    this.rootDir = path.resolve(
      process.env.LOCAL_STORAGE_DIR || path.resolve(__dirname, '../../../../.local-storage'),
    );
  }

  public buildScopedKey(params: ScopedKeyParams): string {
    return buildWorkspaceScopedStorageKey(params);
  }

  public async createPresignedUpload(
    params: PresignedUploadParams,
  ): Promise<PresignedUploadResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 300;
    const expiresEpoch = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = this.signUploadParams(
      params.storageKey,
      params.contentType,
      params.sizeBytes,
      expiresEpoch,
    );

    const apiBase =
      process.env.API_PUBLIC_URL || `http://localhost:${process.env.API_PORT || 4000}`;
    const query = new URLSearchParams({
      key: params.storageKey,
      contentType: params.contentType,
      sizeBytes: String(params.sizeBytes),
      expires: String(expiresEpoch),
      sig: signature,
    });

    return {
      uploadUrl: `${apiBase}/storage/local-upload?${query.toString()}`,
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
    };
  }

  public async headObject(storageKey: string): Promise<HeadObjectResult> {
    const filePath = this.resolveSafePath(storageKey);
    try {
      const stat = await fs.stat(filePath);
      return { exists: stat.isFile(), contentLength: stat.size };
    } catch {
      return { exists: false };
    }
  }

  public async getObjectBytes(storageKey: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(storageKey);
    return fs.readFile(filePath);
  }

  public verifyUploadRequestParams(params: {
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    expires: number;
    signature: string;
  }): void {
    if (process.env.NODE_ENV === 'production' || process.env.S3_BUCKET) {
      throw new ForbiddenException('Local upload endpoint is disabled');
    }

    if (params.sizeBytes <= 0 || params.sizeBytes > MAX_DOCUMENT_SIZE_BYTES) {
      throw new BadRequestException('Invalid declared upload size');
    }

    const nowEpoch = Math.floor(Date.now() / 1000);
    if (params.expires < nowEpoch) {
      throw new ForbiddenException('Presigned upload URL has expired');
    }

    const expectedSig = this.signUploadParams(
      params.storageKey,
      params.contentType,
      params.sizeBytes,
      params.expires,
    );

    const sigBuf = Buffer.from(params.signature, 'hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      throw new ForbiddenException('Invalid presigned upload signature');
    }

    // Validate storage key path before accepting any bytes
    this.resolveSafePath(params.storageKey);
  }

  public async writeVerifiedLocalUpload(params: {
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    expires: number;
    signature: string;
    body: Buffer;
  }): Promise<void> {
    this.verifyUploadRequestParams(params);

    if (params.body.length > params.sizeBytes) {
      throw new BadRequestException('Uploaded payload exceeds declared sizeBytes');
    }

    const filePath = this.resolveSafePath(params.storageKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, params.body);
  }

  public signUploadParams(
    storageKey: string,
    contentType: string,
    sizeBytes: number,
    expiresEpoch: number,
  ): string {
    const secret = process.env.LOCAL_STORAGE_HMAC_SECRET || EPHEMERAL_SESSION_SECRET;
    return crypto
      .createHmac('sha256', secret)
      .update(`${storageKey}|${contentType}|${sizeBytes}|${expiresEpoch}`)
      .digest('hex');
  }

  private resolveSafePath(storageKey: string): string {
    if (storageKey.includes('..') || path.isAbsolute(storageKey)) {
      throw new BadRequestException('Invalid storage key path');
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new BadRequestException('Invalid storage key path');
    }
    return resolved;
  }
}
