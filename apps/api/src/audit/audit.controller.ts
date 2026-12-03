import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuditEventDto, TenantContext } from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { AuditService } from './audit.service';

@ApiTags('Audit')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/audit-events')
@UseGuards(AuthGuard, WorkspaceContextGuard)
export class AuditController {
  constructor(
    @Inject(AuditService)
    private readonly auditService: AuditService,
  ) {}

  @Get()
  @RequireRoles('OWNER', 'ADMIN')
  @ApiOperation({ summary: 'List workspace audit events (OWNER or ADMIN only)' })
  @ApiResponse({ status: 200, description: 'Audit events list' })
  @ApiResponse({ status: 403, description: 'Insufficient role or cross-tenant access denied' })
  public async list(@CurrentTenant() tenant: TenantContext): Promise<AuditEventDto[]> {
    return this.auditService.listForWorkspace(tenant);
  }
}
