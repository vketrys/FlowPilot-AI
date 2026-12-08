import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CompleteDocumentUploadInput,
  DocumentDto,
  DocumentVersionDto,
  hasAllowedRole,
  InitiateDocumentUploadInput,
  InitiateDocumentUploadResponse,
  TenantContext,
} from '@flowpilot/contracts';
import * as crypto from 'crypto';
import { PrismaService } from '../database/prisma.service';
import { STORAGE_PROVIDER, StorageProvider } from '../storage/storage.types';

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER)
    private readonly storage: StorageProvider,
  ) {}

  public async list(tenant: TenantContext): Promise<DocumentDto[]> {
    return this.prisma.document.findMany({
      where: { workspaceId: tenant.workspaceId },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getById(tenant: TenantContext, documentId: string): Promise<DocumentDto> {
    const document = await this.prisma.document.findFirst({
      where: {
        id: documentId,
        workspaceId: tenant.workspaceId,
      },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    return document;
  }

  public async initiateUpload(
    tenant: TenantContext,
    input: InitiateDocumentUploadInput,
  ): Promise<InitiateDocumentUploadResponse> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to upload documents');
    }

    const documentId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    const storageKey = this.storage.buildScopedKey({
      workspaceId: tenant.workspaceId,
      documentId,
      versionId,
      fileName: input.fileName,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const document = await tx.document.create({
        data: {
          id: documentId,
          workspaceId: tenant.workspaceId,
          title: input.title,
          createdById: tenant.userId,
        },
      });

      const version = await tx.documentVersion.create({
        data: {
          id: versionId,
          workspaceId: tenant.workspaceId,
          documentId: document.id,
          versionNumber: 1,
          status: 'PENDING_UPLOAD',
          storageKey,
          fileName: input.fileName,
          contentType: input.contentType,
          sizeBytes: input.sizeBytes,
        },
      });

      return { document, version };
    });

    const presigned = await this.storage.createPresignedUpload({
      storageKey,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });

    return {
      document: created.document,
      version: created.version,
      uploadUrl: presigned.uploadUrl,
      expiresAt: presigned.expiresAt,
    };
  }

  public async initiateReupload(
    tenant: TenantContext,
    documentId: string,
    input: InitiateDocumentUploadInput,
  ): Promise<InitiateDocumentUploadResponse> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to upload documents');
    }

    const document = await this.prisma.document.findFirst({
      where: {
        id: documentId,
        workspaceId: tenant.workspaceId,
      },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
        },
      },
    });

    if (!document) {
      throw new NotFoundException('Document not found');
    }

    const nextVersionNumber = (document.versions[0]?.versionNumber ?? 0) + 1;
    const versionId = crypto.randomUUID();
    const storageKey = this.storage.buildScopedKey({
      workspaceId: tenant.workspaceId,
      documentId: document.id,
      versionId,
      fileName: input.fileName,
    });

    const version = await this.prisma.documentVersion.create({
      data: {
        id: versionId,
        workspaceId: tenant.workspaceId,
        documentId: document.id,
        versionNumber: nextVersionNumber,
        status: 'PENDING_UPLOAD',
        storageKey,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
      },
    });

    const presigned = await this.storage.createPresignedUpload({
      storageKey,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });

    return {
      document,
      version,
      uploadUrl: presigned.uploadUrl,
      expiresAt: presigned.expiresAt,
    };
  }

  public async completeUpload(
    tenant: TenantContext,
    documentId: string,
    versionId: string,
    input: CompleteDocumentUploadInput,
  ): Promise<DocumentVersionDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to complete upload');
    }

    const version = await this.prisma.documentVersion.findFirst({
      where: {
        id: versionId,
        documentId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!version) {
      throw new NotFoundException('Document version not found');
    }

    if (version.status !== 'PENDING_UPLOAD') {
      throw new ConflictException(`Document version is already in status ${version.status}`);
    }

    const objectMeta = await this.storage.headObject(version.storageKey);
    if (!objectMeta.exists) {
      throw new BadRequestException('Uploaded object not found in storage');
    }

    if (
      objectMeta.contentLength !== undefined &&
      (objectMeta.contentLength <= 0 || objectMeta.contentLength > version.sizeBytes)
    ) {
      throw new BadRequestException('Uploaded object size does not match declared bounds');
    }

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.documentVersion.updateMany({
        where: {
          id: version.id,
          workspaceId: tenant.workspaceId,
          status: 'PENDING_UPLOAD',
        },
        data: {
          status: 'QUEUED',
          checksumSha256: input.checksumSha256 ?? null,
        },
      });

      if (claimed.count !== 1) {
        throw new ConflictException('Document version was already completed');
      }

      await tx.outboxEvent.create({
        data: {
          workspaceId: tenant.workspaceId,
          aggregateType: 'DocumentVersion',
          aggregateId: version.id,
          eventType: 'document.version.uploaded',
          payload: {
            workspaceId: tenant.workspaceId,
            documentId: version.documentId,
            documentVersionId: version.id,
            storageKey: version.storageKey,
            contentType: version.contentType,
            sizeBytes: version.sizeBytes,
          },
          status: 'PENDING',
        },
      });

      const updated = await tx.documentVersion.findFirst({
        where: { id: version.id, workspaceId: tenant.workspaceId },
      });

      return updated!;
    });
  }
}
