import { Inject, Injectable } from '@nestjs/common';
import { AuditEventDto, TenantContext } from '@flowpilot/contracts';
import { PrismaService } from '../database/prisma.service';

export interface RecordAuditParams {
  readonly workspaceId: string;
  readonly actorUserId: string;
  readonly eventType: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly metadata: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  public async record(params: RecordAuditParams): Promise<AuditEventDto> {
    return this.prisma.auditEvent.create({
      data: {
        workspaceId: params.workspaceId,
        actorUserId: params.actorUserId,
        eventType: params.eventType,
        entityType: params.entityType,
        entityId: params.entityId,
        metadata: params.metadata as object,
      },
    });
  }

  public async listForWorkspace(tenant: TenantContext): Promise<AuditEventDto[]> {
    return this.prisma.auditEvent.findMany({
      where: { workspaceId: tenant.workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
