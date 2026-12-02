import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AddWorkspaceMemberInput,
  hasAllowedRole,
  TenantContext,
  WorkspaceMemberDto,
  WorkspaceWithRoleDto,
} from '@flowpilot/contracts';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class WorkspacesService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  public async listForUser(userId: string): Promise<WorkspaceWithRoleDto[]> {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: { workspace: true },
      orderBy: { workspace: { name: 'asc' } },
    });

    return memberships.map((membership) => ({
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      createdAt: membership.workspace.createdAt,
      updatedAt: membership.workspace.updatedAt,
      role: membership.role,
    }));
  }

  public async getWorkspace(tenant: TenantContext): Promise<WorkspaceWithRoleDto> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: tenant.workspaceId },
    });

    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
      role: tenant.role,
    };
  }

  public async listMembers(tenant: TenantContext): Promise<WorkspaceMemberDto[]> {
    const members = await this.prisma.workspaceMember.findMany({
      where: { workspaceId: tenant.workspaceId },
      include: { user: true },
      orderBy: { joinedAt: 'asc' },
    });

    return members.map((member) => ({
      id: member.id,
      workspaceId: member.workspaceId,
      userId: member.userId,
      role: member.role,
      joinedAt: member.joinedAt,
      updatedAt: member.updatedAt,
      user: {
        id: member.user.id,
        email: member.user.email,
        name: member.user.name,
        avatarUrl: member.user.avatarUrl,
        createdAt: member.user.createdAt,
        updatedAt: member.user.updatedAt,
      },
    }));
  }

  public async addMember(
    tenant: TenantContext,
    input: AddWorkspaceMemberInput,
  ): Promise<WorkspaceMemberDto> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN'])) {
      throw new ForbiddenException('Only workspace OWNER or ADMIN can add members');
    }

    if (input.role === 'OWNER' && tenant.role !== 'OWNER') {
      throw new ForbiddenException('Only a workspace OWNER can assign the OWNER role');
    }

    const targetUser = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!targetUser) {
      throw new NotFoundException('Target user does not exist');
    }

    const existing = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: tenant.workspaceId,
          userId: targetUser.id,
        },
      },
    });

    if (existing) {
      throw new ConflictException('User is already a member of this workspace');
    }

    const created = await this.prisma.workspaceMember.create({
      data: {
        workspaceId: tenant.workspaceId,
        userId: targetUser.id,
        role: input.role,
      },
      include: { user: true },
    });

    return {
      id: created.id,
      workspaceId: created.workspaceId,
      userId: created.userId,
      role: created.role,
      joinedAt: created.joinedAt,
      updatedAt: created.updatedAt,
      user: {
        id: created.user.id,
        email: created.user.email,
        name: created.user.name,
        avatarUrl: created.user.avatarUrl,
        createdAt: created.user.createdAt,
        updatedAt: created.user.updatedAt,
      },
    };
  }
}
