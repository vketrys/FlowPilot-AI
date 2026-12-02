import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CreateTaskInput,
  CreateTaskSchema,
  ListTasksQuery,
  ListTasksQuerySchema,
  TASK_STATUSES,
  TaskDto,
  TenantContext,
  UpdateTaskInput,
  UpdateTaskSchema,
} from '@flowpilot/contracts';
import { AuthGuard } from '../auth/auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireRoles } from '../tenancy/require-roles.decorator';
import { CurrentTenant } from '../tenancy/tenant-context.decorator';
import { WorkspaceContextGuard } from '../tenancy/workspace-context.guard';
import { TasksService } from './tasks.service';

@ApiTags('Tasks')
@ApiBearerAuth()
@Controller('workspaces/:workspaceId/tasks')
@UseGuards(AuthGuard, WorkspaceContextGuard)
export class TasksController {
  constructor(
    @Inject(TasksService)
    private readonly tasksService: TasksService,
  ) {}

  @Get()
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'List tasks in the verified workspace' })
  @ApiQuery({ name: 'status', enum: TASK_STATUSES, required: false })
  @ApiResponse({ status: 200, description: 'Workspace tasks list' })
  @ApiResponse({ status: 403, description: 'Cross-tenant access denied' })
  public async list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(ListTasksQuerySchema)) query: ListTasksQuery,
  ): Promise<TaskDto[]> {
    return this.tasksService.list(tenant, query);
  }

  @Get(':taskId')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER', 'VIEWER')
  @ApiOperation({ summary: 'Get a single task in the verified workspace' })
  @ApiResponse({ status: 200, description: 'Task details' })
  @ApiResponse({ status: 404, description: 'Task not found in workspace' })
  public async getById(
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId') taskId: string,
  ): Promise<TaskDto> {
    return this.tasksService.getById(tenant, taskId);
  }

  @Post()
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Create a task in the verified workspace' })
  @ApiResponse({ status: 201, description: 'Task created' })
  @ApiResponse({ status: 403, description: 'Insufficient role or cross-tenant access denied' })
  public async create(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(CreateTaskSchema)) body: CreateTaskInput,
  ): Promise<TaskDto> {
    return this.tasksService.create(tenant, body);
  }

  @Patch(':taskId')
  @RequireRoles('OWNER', 'ADMIN', 'MEMBER')
  @ApiOperation({ summary: 'Update a task in the verified workspace' })
  @ApiResponse({ status: 200, description: 'Task updated' })
  @ApiResponse({ status: 403, description: 'Insufficient role or cross-tenant access denied' })
  @ApiResponse({ status: 404, description: 'Task not found in workspace' })
  public async update(
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId') taskId: string,
    @Body(new ZodValidationPipe(UpdateTaskSchema)) body: UpdateTaskInput,
  ): Promise<TaskDto> {
    return this.tasksService.update(tenant, taskId, body);
  }

  @Delete(':taskId')
  @RequireRoles('OWNER', 'ADMIN')
  @ApiOperation({ summary: 'Delete a task in the verified workspace (OWNER or ADMIN only)' })
  @ApiResponse({ status: 200, description: 'Task deleted' })
  @ApiResponse({ status: 403, description: 'Only OWNER or ADMIN can delete tasks' })
  @ApiResponse({ status: 404, description: 'Task not found in workspace' })
  public async remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('taskId') taskId: string,
  ): Promise<{ deleted: true; id: string }> {
    return this.tasksService.remove(tenant, taskId);
  }
}
