import { AiBudgetGuard, EmbeddingProvider } from '@flowpilot/ai';
import { DocumentUploadedEventSchema } from '@flowpilot/contracts';
import { PrismaClient } from '@flowpilot/database';
import { parseDocumentToChunks, PermanentFormatError } from '../parsing/document-parser.js';
import { QueueAdapter, QueueMessage } from '../queue/queue.types.js';
import { WorkerStorageReader } from '../storage/worker-storage.js';

export type IngestionPrisma = Pick<
  PrismaClient,
  'documentVersion' | 'documentChunk' | '$transaction'
>;

export interface IngestionProcessorOptions {
  readonly prisma: IngestionPrisma;
  readonly storage: WorkerStorageReader;
  readonly queue: QueueAdapter;
  readonly embeddingProvider?: EmbeddingProvider;
  readonly budgetGuard?: AiBudgetGuard;
  readonly maxAttempts?: number;
}

export class IngestionProcessor {
  private readonly prisma: IngestionPrisma;
  private readonly storage: WorkerStorageReader;
  private readonly queue: QueueAdapter;
  private readonly embeddingProvider?: EmbeddingProvider;
  private readonly budgetGuard?: AiBudgetGuard;
  private readonly maxAttempts: number;

  constructor(options: IngestionProcessorOptions) {
    this.prisma = options.prisma;
    this.storage = options.storage;
    this.queue = options.queue;
    this.embeddingProvider = options.embeddingProvider;
    this.budgetGuard = options.budgetGuard;
    this.maxAttempts = options.maxAttempts ?? 3;
  }

  public async processMessage(message: QueueMessage): Promise<'READY' | 'RETRIED' | 'DLQ'> {
    const parsed = DocumentUploadedEventSchema.safeParse(message.payload);
    if (!parsed.success) {
      await this.queue.sendToDlq(message, 'PERMANENT_INVALID_FORMAT: invalid event payload');
      return 'DLQ';
    }

    const event = parsed.data;
    const version = await this.prisma.documentVersion.findUnique({
      where: { id: event.documentVersionId },
    });

    const expectedPrefix = version
      ? `workspaces/${version.workspaceId}/documents/${version.documentId}/versions/${version.id}/`
      : '';

    if (
      !version ||
      version.workspaceId !== event.workspaceId ||
      version.documentId !== event.documentId ||
      version.storageKey !== event.storageKey ||
      version.contentType !== event.contentType ||
      !version.storageKey.startsWith(expectedPrefix)
    ) {
      await this.queue.sendToDlq(
        message,
        'TENANT_MISMATCH: version missing, workspace/document mismatch, or storageKey mismatch',
      );
      return 'DLQ';
    }

    // Idempotent skip for duplicate deliveries on already-READY versions
    if (version.status === 'READY') {
      await this.queue.ack(message);
      return 'READY';
    }

    await this.prisma.documentVersion.update({
      where: { id: version.id },
      data: {
        status: 'PROCESSING',
        failureCategory: null,
        errorMessage: null,
      },
    });

    try {
      // Always read from authoritative DB storageKey and contentType, never queue payload copies
      const bytes = await this.storage.getObjectBytes(version.storageKey);
      const chunks = await parseDocumentToChunks(bytes, version.contentType);

      if (this.embeddingProvider && this.budgetGuard) {
        const estimatedTokens = chunks.reduce(
          (sum, c) => sum + Math.max(1, Math.ceil(c.content.length / 4)),
          0,
        );
        await this.budgetGuard.assertWithinBudget(version.workspaceId, estimatedTokens);
      }

      const embedResult = this.embeddingProvider
        ? await this.embeddingProvider.embedTexts(chunks.map((c) => c.content))
        : null;

      if (embedResult && this.budgetGuard) {
        await this.budgetGuard.recordUsage({
          workspaceId: version.workspaceId,
          model: embedResult.model,
          operation: 'worker.embed_chunks',
          inputTokens: embedResult.usage.inputTokens,
          outputTokens: 0,
          estimatedCostUsd: embedResult.usage.estimatedCostUsd,
        });
      }

      await this.prisma.$transaction(async (tx) => {
        for (let i = 0; i < chunks.length; i += 1) {
          const chunk = chunks[i];
          const saved = await tx.documentChunk.upsert({
            where: {
              documentVersionId_pageNumber_chunkIndex: {
                documentVersionId: version.id,
                pageNumber: chunk.pageNumber,
                chunkIndex: chunk.chunkIndex,
              },
            },
            update: {
              content: chunk.content,
              contentHash: chunk.contentHash,
            },
            create: {
              workspaceId: version.workspaceId,
              documentVersionId: version.id,
              pageNumber: chunk.pageNumber,
              chunkIndex: chunk.chunkIndex,
              content: chunk.content,
              contentHash: chunk.contentHash,
            },
          });

          const vector = embedResult?.embeddings[i];
          const txWithRaw = tx as unknown as {
            $executeRaw?: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
          };
          if (vector && typeof txWithRaw.$executeRaw === 'function') {
            const vectorLiteral = `[${vector.map((n) => Number(n)).join(',')}]`;
            await txWithRaw.$executeRaw`
              UPDATE "document_chunks"
              SET "embedding" = ${vectorLiteral}::vector
              WHERE "id" = ${saved.id} AND "workspace_id" = ${version.workspaceId}
            `;
          }
        }

        await tx.documentVersion.update({
          where: { id: version.id },
          data: {
            status: 'READY',
            failureCategory: null,
            errorMessage: null,
          },
        });
      });

      await this.queue.ack(message);
      return 'READY';
    } catch (error) {
      const messageText = error instanceof Error ? error.message : 'Unknown ingestion error';

      if (error instanceof PermanentFormatError) {
        await this.prisma.documentVersion.update({
          where: { id: version.id },
          data: {
            status: 'FAILED',
            failureCategory: 'PERMANENT_INVALID_FORMAT',
            errorMessage: messageText,
          },
        });
        await this.queue.sendToDlq(message, messageText);
        return 'DLQ';
      }

      if (message.receiveCount >= this.maxAttempts) {
        await this.prisma.documentVersion.update({
          where: { id: version.id },
          data: {
            status: 'FAILED',
            failureCategory: 'RETRY_EXHAUSTED',
            errorMessage: messageText,
          },
        });
        await this.queue.sendToDlq(message, messageText);
        return 'DLQ';
      }

      const backoffSeconds = Math.min(30, Math.pow(2, message.receiveCount));
      await this.queue.retry(message, backoffSeconds);
      return 'RETRIED';
    }
  }
}
