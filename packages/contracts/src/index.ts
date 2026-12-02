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
