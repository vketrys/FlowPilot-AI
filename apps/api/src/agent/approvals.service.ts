import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActionProposalDto, hasAllowedRole, TenantContext } from '@flowpilot/contracts';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { AgentToolsRegistry, computeArgumentsHash } from './agent-tools.registry';

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AgentToolsRegistry)
    private readonly tools: AgentToolsRegistry,
    @Inject(AuditService)
    private readonly audit: AuditService,
  ) {}

  public async listProposals(tenant: TenantContext): Promise<ActionProposalDto[]> {
    return this.prisma.actionProposal.findMany({
      where: { workspaceId: tenant.workspaceId },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async approveAndExecute(
    tenant: TenantContext,
    proposalId: string,
  ): Promise<ActionProposalDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to approve proposals');
    }

    const proposal = await this.prisma.actionProposal.findFirst({
      where: {
        id: proposalId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!proposal) {
      throw new NotFoundException('Action proposal not found');
    }

    if (proposal.status !== 'PENDING_APPROVAL') {
      throw new ConflictException(`Proposal is already in status ${proposal.status}`);
    }

    if (proposal.expiresAt.getTime() < Date.now()) {
      await this.prisma.actionProposal.updateMany({
        where: {
          id: proposal.id,
          workspaceId: tenant.workspaceId,
          status: 'PENDING_APPROVAL',
        },
        data: { status: 'EXPIRED' },
      });
      throw new ConflictException('Action proposal has expired');
    }

    const currentHash = computeArgumentsHash(proposal.argumentsJson);
    if (currentHash !== proposal.argumentsHash) {
      await this.prisma.actionProposal.updateMany({
        where: {
          id: proposal.id,
          workspaceId: tenant.workspaceId,
          status: 'PENDING_APPROVAL',
        },
        data: {
          status: 'FAILED',
          errorMessage: 'Arguments hash integrity check failed',
        },
      });
      throw new ConflictException('Proposal payload integrity check failed');
    }

    // Atomic compare-and-swap claim so concurrent approvals execute at most once
    const claimed = await this.prisma.actionProposal.updateMany({
      where: {
        id: proposal.id,
        workspaceId: tenant.workspaceId,
        status: 'PENDING_APPROVAL',
      },
      data: {
        status: 'APPROVED',
        decidedById: tenant.userId,
        decidedAt: new Date(),
      },
    });

    if (claimed.count !== 1) {
      throw new ConflictException('Proposal was already claimed by another request');
    }

    // Re-authorize membership immediately before execution
    const freshMembership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: tenant.workspaceId,
          userId: tenant.userId,
        },
      },
    });

    if (!freshMembership || !hasAllowedRole(freshMembership.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      await this.prisma.actionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'FAILED',
          errorMessage: 'Approver membership or role revoked prior to execution',
        },
      });
      throw new ForbiddenException('Approver is no longer authorized to execute this action');
    }

    const freshTenant: TenantContext = {
      workspaceId: freshMembership.workspaceId,
      userId: freshMembership.userId,
      role: freshMembership.role,
    };

    try {
      const result = await this.tools.executeApprovedWriteTool(
        freshTenant,
        proposal.toolName,
        proposal.argumentsJson,
      );

      const executed = await this.prisma.actionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'EXECUTED',
          executedAt: new Date(),
          resultJson: result as object,
        },
      });

      await this.audit.record({
        workspaceId: tenant.workspaceId,
        actorUserId: tenant.userId,
        eventType: 'proposal.approved_and_executed',
        entityType: 'ActionProposal',
        entityId: proposal.id,
        metadata: {
          toolName: proposal.toolName,
          idempotencyKey: proposal.idempotencyKey,
          argumentsHash: proposal.argumentsHash,
        },
      });

      return executed;
    } catch (error) {
      await this.prisma.actionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'FAILED',
          errorMessage: error instanceof Error ? error.message : 'Execution failed',
        },
      });
      throw error;
    }
  }

  public async deny(tenant: TenantContext, proposalId: string): Promise<ActionProposalDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to deny proposals');
    }

    const proposal = await this.prisma.actionProposal.findFirst({
      where: {
        id: proposalId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!proposal) {
      throw new NotFoundException('Action proposal not found');
    }

    const updated = await this.prisma.actionProposal.updateMany({
      where: {
        id: proposal.id,
        workspaceId: tenant.workspaceId,
        status: 'PENDING_APPROVAL',
      },
      data: {
        status: 'DENIED',
        decidedById: tenant.userId,
        decidedAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      throw new ConflictException(`Proposal is already in status ${proposal.status}`);
    }

    const denied = await this.prisma.actionProposal.findFirst({
      where: { id: proposal.id, workspaceId: tenant.workspaceId },
    });

    await this.audit.record({
      workspaceId: tenant.workspaceId,
      actorUserId: tenant.userId,
      eventType: 'proposal.denied',
      entityType: 'ActionProposal',
      entityId: proposal.id,
      metadata: { toolName: proposal.toolName },
    });

    return denied!;
  }
}
