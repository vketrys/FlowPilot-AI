import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ActionProposalDto,
  AllowedWriteToolSchema,
  CreateTaskSchema,
  hasAllowedRole,
  TenantContext,
} from '@flowpilot/contracts';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { computeProposalIntegrityHash } from './agent-tools.registry';

@Injectable()
export class ApprovalsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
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

    const now = new Date();
    if (proposal.expiresAt.getTime() <= now.getTime()) {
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

    const currentHash = computeProposalIntegrityHash({
      workspaceId: proposal.workspaceId,
      toolName: proposal.toolName,
      argumentsJson: proposal.argumentsJson,
      requestedById: proposal.requestedById,
      expiresAt: proposal.expiresAt,
      idempotencyKey: proposal.idempotencyKey,
    });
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

    // Single atomic transaction: CAS claim + fresh RBAC re-auth + tool write + EXECUTED + AuditEvent
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.actionProposal.updateMany({
        where: {
          id: proposal.id,
          workspaceId: tenant.workspaceId,
          status: 'PENDING_APPROVAL',
          expiresAt: { gt: now },
        },
        data: {
          status: 'APPROVED',
          decidedById: tenant.userId,
          decidedAt: now,
        },
      });

      if (claimed.count !== 1) {
        throw new ConflictException('Proposal was already claimed or expired');
      }

      const freshMembership = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: tenant.workspaceId,
            userId: tenant.userId,
          },
        },
      });

      if (!freshMembership || !hasAllowedRole(freshMembership.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
        throw new ForbiddenException('Approver is no longer authorized to execute this action');
      }

      const parsedTool = AllowedWriteToolSchema.safeParse(proposal.toolName);
      if (!parsedTool.success || parsedTool.data !== 'create_task') {
        throw new ForbiddenException(`Tool '${proposal.toolName}' is not allowlisted`);
      }

      const taskInput = CreateTaskSchema.parse(proposal.argumentsJson);
      const createdTask = await tx.task.create({
        data: {
          workspaceId: freshMembership.workspaceId,
          title: taskInput.title,
          description: taskInput.description ?? null,
          status: taskInput.status,
          createdById: freshMembership.userId,
          assigneeId: taskInput.assigneeId ?? null,
          dueDate: taskInput.dueDate ? new Date(taskInput.dueDate) : null,
        },
      });

      const executed = await tx.actionProposal.update({
        where: { id: proposal.id },
        data: {
          status: 'EXECUTED',
          executedAt: new Date(),
          resultJson: createdTask as object,
        },
      });

      await tx.auditEvent.create({
        data: {
          workspaceId: tenant.workspaceId,
          actorUserId: tenant.userId,
          eventType: 'proposal.approved_and_executed',
          entityType: 'ActionProposal',
          entityId: proposal.id,
          metadata: {
            toolName: proposal.toolName,
            idempotencyKey: proposal.idempotencyKey,
            argumentsHash: proposal.argumentsHash,
            createdTaskId: createdTask.id,
          },
        },
      });

      return executed;
    });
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
      throw new ConflictException('Proposal is no longer pending approval');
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
