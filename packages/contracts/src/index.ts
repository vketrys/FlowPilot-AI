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

export const DOCUMENT_STATUSES = [
  'PENDING_UPLOAD',
  'UPLOADED',
  'QUEUED',
  'PROCESSING',
  'READY',
  'FAILED',
] as const;
export const DocumentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const ALLOWED_DOCUMENT_MIME_TYPES = ['application/pdf', 'text/plain'] as const;
export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB

export const InitiateDocumentUploadSchema = z.object({
  title: z.string().trim().min(1, 'Document title is required').max(200),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[a-zA-Z0-9._-]+$/, 'File name contains unsupported characters'),
  contentType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
  sizeBytes: z.number().int().positive().max(MAX_DOCUMENT_SIZE_BYTES),
});
export type InitiateDocumentUploadInput = z.infer<typeof InitiateDocumentUploadSchema>;

export const CompleteDocumentUploadSchema = z.object({
  checksumSha256: z
    .string()
    .regex(/^[a-fA-F0-9]{64}$/)
    .optional(),
});
export type CompleteDocumentUploadInput = z.infer<typeof CompleteDocumentUploadSchema>;

export interface DocumentVersionDto {
  id: string;
  workspaceId: string;
  documentId: string;
  versionNumber: number;
  status: DocumentStatus;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string | null;
  failureCategory: string | null;
  errorMessage: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface DocumentDto {
  id: string;
  workspaceId: string;
  title: string;
  createdById: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  versions?: DocumentVersionDto[];
}

export interface InitiateDocumentUploadResponse {
  document: DocumentDto;
  version: DocumentVersionDto;
  uploadUrl: string;
  expiresAt: string;
}

export const FAILURE_CATEGORIES = [
  'TRANSIENT_STORAGE_ERROR',
  'RETRY_EXHAUSTED',
  'PERMANENT_INVALID_FORMAT',
  'TENANT_MISMATCH',
] as const;
export const FailureCategorySchema = z.enum(FAILURE_CATEGORIES);
export type FailureCategory = z.infer<typeof FailureCategorySchema>;

export const DocumentUploadedEventSchema = z.object({
  workspaceId: z.string().min(1),
  documentId: z.string().min(1),
  documentVersionId: z.string().min(1),
  storageKey: z.string().min(1),
  contentType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
  sizeBytes: z.number().int().positive(),
});
export type DocumentUploadedEvent = z.infer<typeof DocumentUploadedEventSchema>;

export const RagAskSchema = z.object({
  question: z.string().trim().min(3, 'Question must be at least 3 characters').max(1000),
  topK: z.number().int().min(1).max(10).default(5),
  documentId: z.string().min(1).optional(),
});
export type RagAskInput = z.infer<typeof RagAskSchema>;

export interface RagCitationDto {
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  snippet: string;
  score: number;
}

export interface RagAskResponseDto {
  answer: string;
  grounded: boolean;
  citations: RagCitationDto[];
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  };
}

export const PROPOSAL_STATUSES = [
  'PROPOSED',
  'PENDING_APPROVAL',
  'APPROVED',
  'DENIED',
  'EXPIRED',
  'EXECUTED',
  'FAILED',
] as const;
export const ProposalStatusSchema = z.enum(PROPOSAL_STATUSES);
export type ProposalStatus = z.infer<typeof ProposalStatusSchema>;

export const AGENT_RUN_STATUSES = ['RUNNING', 'COMPLETED', 'FAILED'] as const;
export const AgentRunStatusSchema = z.enum(AGENT_RUN_STATUSES);
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>;

export const ALLOWED_WRITE_TOOLS = ['create_task'] as const;
export const AllowedWriteToolSchema = z.enum(ALLOWED_WRITE_TOOLS);
export type AllowedWriteTool = z.infer<typeof AllowedWriteToolSchema>;

export const StartAgentRunSchema = z.object({
  goal: z.string().trim().min(3, 'Agent goal must be at least 3 characters').max(1000),
  maxSteps: z.number().int().min(1).max(6).default(4),
  documentId: z.string().min(1).optional(),
});
export type StartAgentRunInput = z.infer<typeof StartAgentRunSchema>;

export interface ActionProposalDto {
  id: string;
  workspaceId: string;
  agentRunId: string;
  requestedById: string;
  decidedById: string | null;
  toolName: string;
  argumentsJson: unknown;
  argumentsHash: string;
  idempotencyKey: string;
  status: ProposalStatus;
  expiresAt: Date | string;
  decidedAt: Date | string | null;
  executedAt: Date | string | null;
  resultJson: unknown | null;
  errorMessage: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface AgentRunDto {
  id: string;
  workspaceId: string;
  requestedById: string;
  goal: string;
  status: AgentRunStatus;
  stepsUsed: number;
  summary: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  proposals?: ActionProposalDto[];
}

export interface AuditEventDto {
  id: string;
  workspaceId: string;
  actorUserId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: Date | string;
}
