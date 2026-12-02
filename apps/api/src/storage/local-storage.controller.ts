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

    const body = await this.readRawBody(req);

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

  private async readRawBody(req: RawBodyRequest<Request>): Promise<Buffer> {
    if (Buffer.isBuffer(req.rawBody)) {
      return req.rawBody;
    }
    if (Buffer.isBuffer(req.body)) {
      return req.body;
    }
    if (typeof req.body === 'string') {
      return Buffer.from(req.body, 'utf8');
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}
