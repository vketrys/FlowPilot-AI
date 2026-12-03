import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ActionProposalDto,
  AgentRunDto,
  StartAgentRunInput,
  StartAgentRunSchema,
  TenantContext,
} from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { AgentOrchestratorService } from './agent-orchestrator.service';
import { ApprovalsService } from './approvals.service';

@ApiTags('Agent')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/agent')
@UseGuards(AuthGuard, WorkspaceContextGuard)
export class AgentController {
  constructor(
    @Inject(AgentOrchestratorService)
    private readonly orchestrator: AgentOrchestratorService,
    @Inject(ApprovalsService)
    private readonly approvals: ApprovalsService,
  ) {}

  @Post('runs')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Start a bounded agent run that proposes follow-up tasks' })
  @ApiResponse({ status: 201, description: 'Agent run completed with pending proposals' })
  @ApiResponse({ status: 403, description: 'Insufficient role or cross-tenant access denied' })
  public async startRun(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(StartAgentRunSchema)) body: StartAgentRunInput,
  ): Promise<AgentRunDto> {
    return this.orchestrator.startRun(tenant, body);
  }

  @Get('proposals')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'List action proposals in the verified workspace' })
  @ApiResponse({ status: 200, description: 'List of proposals' })
  public async listProposals(@CurrentTenant() tenant: TenantContext): Promise<ActionProposalDto[]> {
    return this.approvals.listProposals(tenant);
  }

  @Post('proposals/:proposalId/approve')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Approve and idempotently execute an immutable action proposal' })
  @ApiResponse({ status: 200, description: 'Proposal approved and executed' })
  @ApiResponse({
    status: 409,
    description: 'Proposal already claimed, denied, expired, or tampered',
  })
  public async approveProposal(
    @CurrentTenant() tenant: TenantContext,
    @Param('proposalId') proposalId: string,
  ): Promise<ActionProposalDto> {
    return this.approvals.approveAndExecute(tenant, proposalId);
  }

  @Post('proposals/:proposalId/deny')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Deny a pending action proposal' })
  @ApiResponse({ status: 200, description: 'Proposal denied' })
  public async denyProposal(
    @CurrentTenant() tenant: TenantContext,
    @Param('proposalId') proposalId: string,
  ): Promise<ActionProposalDto> {
    return this.approvals.deny(tenant, proposalId);
  }
}
