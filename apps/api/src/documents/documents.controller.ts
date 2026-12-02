import { Body, Controller, Get, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CompleteDocumentUploadInput,
  CompleteDocumentUploadSchema,
  DocumentDto,
  DocumentVersionDto,
  InitiateDocumentUploadInput,
  InitiateDocumentUploadSchema,
  InitiateDocumentUploadResponse,
  TenantContext,
} from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { DocumentsService } from './documents.service';

@ApiTags('Documents')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/documents')
@UseGuards(AuthGuard, WorkspaceContextGuard)
export class DocumentsController {
  constructor(
    @Inject(DocumentsService)
    private readonly documentsService: DocumentsService,
  ) {}

  @Get()
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'List documents and versions in the verified workspace' })
  @ApiResponse({ status: 200, description: 'Workspace documents list' })
  public async list(@CurrentTenant() tenant: TenantContext): Promise<DocumentDto[]> {
    return this.documentsService.list(tenant);
  }

  @Get(':documentId')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'Get a single document and its versions' })
  @ApiResponse({ status: 200, description: 'Document details' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  public async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('documentId') documentId: string,
  ): Promise<DocumentDto> {
    return this.documentsService.getById(tenant, documentId);
  }

  @Post()
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Initiate a scoped document upload and receive a presigned URL' })
  @ApiResponse({ status: 201, description: 'Upload initiated' })
  public async initiateUpload(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(InitiateDocumentUploadSchema))
    body: InitiateDocumentUploadInput,
  ): Promise<InitiateDocumentUploadResponse> {
    return this.documentsService.initiateUpload(tenant, body);
  }

  @Post(':documentId/versions')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Create a new version upload for an existing document' })
  @ApiResponse({ status: 201, description: 'Reupload version initiated' })
  public async initiateReupload(
    @CurrentTenant() tenant: TenantContext,
    @Param('documentId') documentId: string,
    @Body(new ZodValidationPipe(InitiateDocumentUploadSchema))
    body: InitiateDocumentUploadInput,
  ): Promise<InitiateDocumentUploadResponse> {
    return this.documentsService.initiateReupload(tenant, documentId, body);
  }

  @Post(':documentId/versions/:versionId/complete')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Mark upload complete and enqueue ingestion via transactional outbox' })
  @ApiResponse({ status: 201, description: 'Upload marked complete and queued' })
  public async completeUpload(
    @CurrentTenant() tenant: TenantContext,
    @Param('documentId') documentId: string,
    @Param('versionId') versionId: string,
    @Body(new ZodValidationPipe(CompleteDocumentUploadSchema))
    body: CompleteDocumentUploadInput,
  ): Promise<DocumentVersionDto> {
    return this.documentsService.completeUpload(tenant, documentId, versionId, body);
  }
}
