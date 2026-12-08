import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasAllowedRole, Role } from '@flowpilot/contracts';
import { PrismaService } from '../database/prisma.service';
import { REQUIRED_ROLES_KEY } from './require-roles.decorator';
import { TenantRequest } from './tenant-context.decorator';

@Injectable()
export class WorkspaceContextGuard implements CanActivate {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(Reflector)
    private readonly reflector: Reflector,
  ) {}

  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required before workspace resolution');
    }

    const workspaceId = this.extractWorkspaceId(request);
    if (!workspaceId) {
      throw new BadRequestException('Workspace identifier is required');
    }

    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId: user.userId,
        },
      },
    });

    if (!membership) {
      throw new ForbiddenException('Access denied for this workspace');
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(REQUIRED_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      throw new ForbiddenException('Route is missing required workspace role policy');
    }

    if (!hasAllowedRole(membership.role, requiredRoles)) {
      throw new ForbiddenException('Insufficient workspace role permissions');
    }

    request.tenantContext = {
      workspaceId: membership.workspaceId,
      userId: membership.userId,
      role: membership.role,
    };

    return true;
  }

  private extractWorkspaceId(request: TenantRequest): string | null {
    const paramWorkspaceId = request.params?.workspaceId;
    if (typeof paramWorkspaceId === 'string' && paramWorkspaceId.trim().length > 0) {
      return paramWorkspaceId.trim();
    }

    const headerWorkspaceId = request.headers['x-workspace-id'];
    if (typeof headerWorkspaceId === 'string' && headerWorkspaceId.trim().length > 0) {
      return headerWorkspaceId.trim();
    }

    return null;
  }
}
