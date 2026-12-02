import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreateTaskInput,
  hasAllowedRole,
  ListTasksQuery,
  TaskDto,
  TenantContext,
  UpdateTaskInput,
} from '@flowpilot/contracts';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class TasksService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  public async list(tenant: TenantContext, query: ListTasksQuery): Promise<TaskDto[]> {
    return this.prisma.task.findMany({
      where: {
        workspaceId: tenant.workspaceId,
        ...(query.status ? { status: query.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async getById(tenant: TenantContext, taskId: string): Promise<TaskDto> {
    const task = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!task) {
      throw new NotFoundException('Task not found');
    }

    return task;
  }

  public async create(tenant: TenantContext, input: CreateTaskInput): Promise<TaskDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to create tasks');
    }

    if (input.assigneeId) {
      await this.assertWorkspaceMember(tenant.workspaceId, input.assigneeId);
    }

    return this.prisma.task.create({
      data: {
        workspaceId: tenant.workspaceId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        createdById: tenant.userId,
        assigneeId: input.assigneeId ?? null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
      },
    });
  }

  public async update(
    tenant: TenantContext,
    taskId: string,
    input: UpdateTaskInput,
  ): Promise<TaskDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('Insufficient permissions to update tasks');
    }

    const existing = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!existing) {
      throw new NotFoundException('Task not found');
    }

    if (input.assigneeId) {
      await this.assertWorkspaceMember(tenant.workspaceId, input.assigneeId);
    }

    return this.prisma.task.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        ...(input.dueDate !== undefined
          ? { dueDate: input.dueDate ? new Date(input.dueDate) : null }
          : {}),
      },
    });
  }

  public async remove(
    tenant: TenantContext,
    taskId: string,
  ): Promise<{ deleted: true; id: string }> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN'])) {
      throw new ForbiddenException('Only workspace OWNER or ADMIN can delete tasks');
    }

    const existing = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        workspaceId: tenant.workspaceId,
      },
    });

    if (!existing) {
      throw new NotFoundException('Task not found');
    }

    await this.prisma.task.delete({
      where: { id: existing.id },
    });

    return { deleted: true, id: existing.id };
  }

  private async assertWorkspaceMember(workspaceId: string, userId: string): Promise<void> {
    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });

    if (!membership) {
      throw new BadRequestException('Assignee must be a member of the workspace');
    }
  }
}
