import { Body, Controller, HttpCode, HttpStatus, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { RagAskInput, RagAskResponseDto, RagAskSchema, TenantContext } from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { RagService } from './rag.service';

@ApiTags('RAG')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/rag')
@UseGuards(AuthGuard, WorkspaceContextGuard)
export class RagController {
  constructor(
    @Inject(RagService)
    private readonly ragService: RagService,
  ) {}

  @Post('ask')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({
    summary: 'Ask a question grounded in workspace documents with page citations',
  })
  @ApiResponse({ status: 200, description: 'Grounded answer with citations' })
  @ApiResponse({ status: 403, description: 'Cross-tenant access denied' })
  @ApiResponse({ status: 429, description: 'Workspace AI budget exceeded' })
  public async ask(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(RagAskSchema)) body: RagAskInput,
  ): Promise<RagAskResponseDto> {
    return this.ragService.ask(tenant, body);
  }
}
