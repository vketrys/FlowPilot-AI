import { z } from 'zod';

/**
 * Shared data contracts, DTOs, and multi-tenant security interfaces for FlowPilot AI.
 */

export const ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

export const ROLE_RANK: Record<Role, number> = {
  VIEWER: 1,
  MEMBER: 2,
  ADMIN: 3,
  OWNER: 4,
};

/**
 * Returns true if `actualRole` is included in `allowedRoles`.
 */
export function hasAllowedRole(actualRole: Role, allowedRoles: readonly Role[]): boolean {
  return allowedRoles.includes(actualRole);
}

/**
 * Returns true if `actualRole` meets or exceeds `minimumRole` in the RBAC hierarchy.
 */
export function hasMinimumRole(actualRole: Role, minimumRole: Role): boolean {
  return ROLE_RANK[actualRole] >= ROLE_RANK[minimumRole];
}

export interface WorkspaceScope {
  readonly workspaceId: string;
}

export interface TenantContext extends WorkspaceScope {
  readonly userId: string;
  readonly role: Role;
}

export interface AuthenticatedUser {
  readonly userId: string;
  readonly email: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly subject: string;
  readonly issuer: string;
}

export interface BaseAuditEntity {
  id: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface UserSummaryDto {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface WorkspaceSummaryDto {
  id: string;
  name: string;
  slug: string;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface WorkspaceWithRoleDto extends WorkspaceSummaryDto {
  role: Role;
}

export interface WorkspaceMemberDto {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  joinedAt: Date | string;
  updatedAt: Date | string;
  user?: UserSummaryDto;
  workspace?: WorkspaceSummaryDto;
}

export const AddWorkspaceMemberSchema = z.object({
  email: z.string().email(),
  role: RoleSchema.default('MEMBER'),
});
export type AddWorkspaceMemberInput = z.infer<typeof AddWorkspaceMemberSchema>;

export const UpdateWorkspaceMemberRoleSchema = z.object({
  role: RoleSchema,
});
export type UpdateWorkspaceMemberRoleInput = z.infer<typeof UpdateWorkspaceMemberRoleSchema>;

export interface ApiErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
    readonly timestamp: string;
  };
}

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'] as const;
export const TaskStatusSchema = z.enum(TASK_STATUSES);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export interface TaskDto {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  createdById: string;
  assigneeId: string | null;
  dueDate: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export const CreateTaskSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().trim().max(2000).optional(),
  status: TaskStatusSchema.default('TODO'),
  assigneeId: z.string().min(1).optional(),
  dueDate: z.string().datetime().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    status: TaskStatusSchema.optional(),
    assigneeId: z.string().min(1).nullable().optional(),
    dueDate: z.string().datetime().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const ListTasksQuerySchema = z.object({
  status: TaskStatusSchema.optional(),
});
export type ListTasksQuery = z.infer<typeof ListTasksQuerySchema>;
