import {
  BadRequestException,
  Controller,
  Inject,
  Put,
  Query,
  RawBodyRequest,
  Req,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Request } from 'express';
import { LocalDiskStorageProvider } from './local-disk-storage.provider';

@ApiExcludeController()
@Controller('storage')
export class LocalStorageController {
  constructor(
    @Inject(LocalDiskStorageProvider)
    private readonly localStorage: LocalDiskStorageProvider,
  ) {}

  @Put('local-upload')
  public async handleLocalUpload(
    @Query('key') key: string,
    @Query('contentType') contentType: string,
    @Query('sizeBytes') sizeBytesRaw: string,
    @Query('expires') expiresRaw: string,
    @Query('sig') sig: string,
    @Req() req: RawBodyRequest<Request>,
  ): Promise<{ uploaded: true; key: string }> {
    const sizeBytes = Number(sizeBytesRaw);
    const expires = Number(expiresRaw);

    if (!key || !contentType || !sig || !Number.isFinite(sizeBytes) || !Number.isFinite(expires)) {
      throw new BadRequestException('Missing required presigned upload query parameters');
    }

    // Verify HMAC signature, expiry, size limit, and path BEFORE buffering request body
    this.localStorage.verifyUploadRequestParams({
      storageKey: key,
      contentType,
      sizeBytes,
      expires,
      signature: sig,
    });

    const body = await this.readRawBody(req, sizeBytes);

    await this.localStorage.writeVerifiedLocalUpload({
      storageKey: key,
      contentType,
      sizeBytes,
      expires,
      signature: sig,
      body,
    });

    return { uploaded: true, key };
  }

  private async readRawBody(req: RawBodyRequest<Request>, maxBytes: number): Promise<Buffer> {
    if (Buffer.isBuffer(req.rawBody)) {
      if (req.rawBody.length > maxBytes) {
        throw new BadRequestException('Uploaded payload exceeds declared sizeBytes');
      }
      return req.rawBody;
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        throw new BadRequestException('Uploaded payload exceeds declared sizeBytes');
      }
      return req.body;
    }
    if (typeof req.body === 'string') {
      const buf = Buffer.from(req.body, 'utf8');
      if (buf.length > maxBytes) {
        throw new BadRequestException('Uploaded payload exceeds declared sizeBytes');
      }
      return buf;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        throw new BadRequestException('Uploaded payload exceeds declared sizeBytes');
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks);
  }
}
