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

  public $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T> {
    return this.client.$queryRaw<T>(query, ...values);
  }
}
