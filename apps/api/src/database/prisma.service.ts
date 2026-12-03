import { Injectable } from '@nestjs/common';
import { prisma, PrismaClient } from '@flowpilot/database';

@Injectable()
export class PrismaService {
  public readonly client: PrismaClient = prisma;

  public get user(): PrismaClient['user'] {
    return this.client.user;
  }

  public get workspace(): PrismaClient['workspace'] {
    return this.client.workspace;
  }

  public get workspaceMember(): PrismaClient['workspaceMember'] {
    return this.client.workspaceMember;
  }

  public get task(): PrismaClient['task'] {
    return this.client.task;
  }

  public get document(): PrismaClient['document'] {
    return this.client.document;
  }

  public get documentVersion(): PrismaClient['documentVersion'] {
    return this.client.documentVersion;
  }

  public get documentChunk(): PrismaClient['documentChunk'] {
    return this.client.documentChunk;
  }

  public get outboxEvent(): PrismaClient['outboxEvent'] {
    return this.client.outboxEvent;
  }

  public get workspaceAiBudget(): PrismaClient['workspaceAiBudget'] {
    return this.client.workspaceAiBudget;
  }

  public get aiUsageLog(): PrismaClient['aiUsageLog'] {
    return this.client.aiUsageLog;
  }

  public $transaction<T>(
    fn: (
      tx: Omit<
        PrismaClient,
        '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
      >,
    ) => Promise<T>,
  ): Promise<T> {
    return this.client.$transaction(fn);
  }

  public $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T> {
    return this.client.$queryRaw<T>(query, ...values);
  }
}
