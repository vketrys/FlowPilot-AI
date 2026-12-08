import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { EmbeddingProvider } from '@flowpilot/ai';
import {
  AllowedWriteToolSchema,
  CreateTaskSchema,
  hasAllowedRole,
  TaskDto,
  TenantContext,
} from '@flowpilot/contracts';
import * as crypto from 'crypto';
import { EMBEDDING_PROVIDER } from '../ai/ai.types';
import {
  RetrievedChunk,
  VECTOR_SEARCH_REPOSITORY,
  VectorSearchRepository,
} from '../rag/vector-search.repository';
import { TasksService } from '../tasks/tasks.service';

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computeArgumentsHash(args: unknown): string {
  return crypto.createHash('sha256').update(canonicalJson(args)).digest('hex');
}

export interface ProposalIntegrityFields {
  readonly workspaceId: string;
  readonly toolName: string;
  readonly argumentsJson: unknown;
  readonly requestedById: string;
  readonly expiresAt: Date;
  readonly idempotencyKey: string;
}

export function computeProposalIntegrityHash(fields: ProposalIntegrityFields): string {
  return computeArgumentsHash({
    workspaceId: fields.workspaceId,
    toolName: fields.toolName,
    argumentsJson: fields.argumentsJson,
    requestedById: fields.requestedById,
    expiresAt: fields.expiresAt.toISOString(),
    idempotencyKey: fields.idempotencyKey,
  });
}

@Injectable()
export class AgentToolsRegistry {
  constructor(
    @Inject(VECTOR_SEARCH_REPOSITORY)
    private readonly vectorSearch: VectorSearchRepository,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddingProvider: EmbeddingProvider,
    @Inject(TasksService)
    private readonly tasksService: TasksService,
  ) {}

  public async searchDocuments(
    tenant: TenantContext,
    query: string,
    documentId?: string,
  ): Promise<RetrievedChunk[]> {
    const embedRes = await this.embeddingProvider.embedTexts([query]);
    const chunks = await this.vectorSearch.searchSimilarChunks({
      workspaceId: tenant.workspaceId,
      queryEmbedding: embedRes.embeddings[0] ?? [],
      topK: 5,
      documentId,
    });
    return chunks.filter((c) => c.workspaceId === tenant.workspaceId);
  }

  public async listTasks(tenant: TenantContext): Promise<TaskDto[]> {
    return this.tasksService.list(tenant, {});
  }

  public async executeApprovedWriteTool(
    tenant: TenantContext,
    toolName: string,
    rawArguments: unknown,
  ): Promise<unknown> {
    if (!hasAllowedRole(tenant.role, ['OWNER', 'ADMIN', 'MEMBER'])) {
      throw new ForbiddenException('User no longer holds permission to execute write tools');
    }

    const parsedTool = AllowedWriteToolSchema.safeParse(toolName);
    if (!parsedTool.success) {
      throw new ForbiddenException(`Tool '${toolName}' is not allowlisted for execution`);
    }

    if (parsedTool.data === 'create_task') {
      const taskInput = CreateTaskSchema.parse(rawArguments);
      return this.tasksService.create(tenant, taskInput);
    }

    throw new ForbiddenException(`Unhandled write tool '${toolName}'`);
  }
}
