import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AddWorkspaceMemberInput,
  AddWorkspaceMemberSchema,
  AuthenticatedUser,
  TenantContext,
  WorkspaceMemberDto,
  WorkspaceWithRoleDto,
} from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { WorkspacesService } from './workspaces.service';

@ApiTags('Workspaces')
@ApiBearerAuth()
@Controller('workspaces')
@UseGuards(AuthGuard)
export class WorkspacesController {
  constructor(
    @Inject(WorkspacesService)
    private readonly workspacesService: WorkspacesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List workspaces the authenticated user belongs to' })
  @ApiResponse({ status: 200, description: 'List of user workspaces with roles' })
  public async listWorkspaces(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<WorkspaceWithRoleDto[]> {
    return this.workspacesService.listForUser(user.userId);
  }

  @Get(':workspaceId')
  @UseGuards(WorkspaceContextGuard)
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'Get workspace details for a verified member' })
  @ApiResponse({ status: 200, description: 'Workspace details' })
  @ApiResponse({ status: 403, description: 'Not a member of this workspace' })
  public async getWorkspace(@CurrentTenant() tenant: TenantContext): Promise<WorkspaceWithRoleDto> {
    return this.workspacesService.getWorkspace(tenant);
  }

  @Get(':workspaceId/members')
  @UseGuards(WorkspaceContextGuard)
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'List members in the verified workspace' })
  @ApiResponse({ status: 200, description: 'Workspace member list' })
  @ApiResponse({ status: 403, description: 'Not a member of this workspace' })
  public async listMembers(@CurrentTenant() tenant: TenantContext): Promise<WorkspaceMemberDto[]> {
    return this.workspacesService.listMembers(tenant);
  }

  @Post(':workspaceId/members')
  @UseGuards(WorkspaceContextGuard)
  @RequireRoles('OWNER', 'ADMIN')
  @ApiOperation({ summary: 'Add a member to the workspace (OWNER or ADMIN only)' })
  @ApiResponse({ status: 201, description: 'Workspace member added' })
  @ApiResponse({ status: 403, description: 'Insufficient role or cross-tenant access denied' })
  public async addMember(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(AddWorkspaceMemberSchema)) body: AddWorkspaceMemberInput,
  ): Promise<WorkspaceMemberDto> {
    return this.workspacesService.addMember(tenant, body);
  }
}
