import { MockAiProvider } from '@flowpilot/ai';
import { beforeEach, describe, expect, it } from 'vitest';
import { DocumentStatus } from '@flowpilot/contracts';
import { IngestionPrisma, IngestionProcessor } from '../src/ingestion/ingestion.processor.js';
import { QueueAdapter, QueueMessage } from '../src/queue/queue.types.js';
import { WorkerStorageReader } from '../src/storage/worker-storage.js';

interface FakeVersion {
  id: string;
  workspaceId: string;
  documentId: string;
  storageKey: string;
  contentType: string;
  status: DocumentStatus;
  failureCategory: string | null;
  errorMessage: string | null;
}

interface FakeChunk {
  id: string;
  workspaceId: string;
  documentVersionId: string;
  pageNumber: number;
  chunkIndex: number;
  content: string;
  contentHash: string;
}

function createFakeIngestionPrisma() {
  let versions: FakeVersion[] = [];
  let chunks: FakeChunk[] = [];

  const reset = (): void => {
    versions = [
      {
        id: 'ver-acme-1',
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        storageKey: 'workspaces/ws-acme/documents/doc-acme-1/versions/ver-acme-1/msa.txt',
        contentType: 'text/plain',
        status: 'QUEUED',
        failureCategory: null,
        errorMessage: null,
      },
      {
        id: 'ver-acme-bad-pdf',
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        storageKey: 'workspaces/ws-acme/documents/doc-acme-1/versions/ver-acme-bad-pdf/bad.pdf',
        contentType: 'application/pdf',
        status: 'QUEUED',
        failureCategory: null,
        errorMessage: null,
      },
      {
        id: 'ver-globex-1',
        workspaceId: 'ws-globex',
        documentId: 'doc-globex-1',
        storageKey: 'workspaces/ws-globex/documents/doc-globex-1/versions/ver-globex-1/nda.txt',
        contentType: 'text/plain',
        status: 'QUEUED',
        failureCategory: null,
        errorMessage: null,
      },
    ];
    chunks = [];
  };

  reset();

  const prismaLike = {
    documentVersion: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        versions.find((v) => v.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeVersion> }) => {
        const idx = versions.findIndex((v) => v.id === where.id);
        versions[idx] = { ...versions[idx], ...data };
        return versions[idx];
      },
    },
    documentChunk: {
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: {
          documentVersionId_pageNumber_chunkIndex: {
            documentVersionId: string;
            pageNumber: number;
            chunkIndex: number;
          };
        };
        create: Omit<FakeChunk, 'id'>;
        update: Partial<FakeChunk>;
      }) => {
        const key = where.documentVersionId_pageNumber_chunkIndex;
        const existingIdx = chunks.findIndex(
          (c) =>
            c.documentVersionId === key.documentVersionId &&
            c.pageNumber === key.pageNumber &&
            c.chunkIndex === key.chunkIndex,
        );
        if (existingIdx >= 0) {
          chunks[existingIdx] = { ...chunks[existingIdx], ...update };
          return chunks[existingIdx];
        }
        const created: FakeChunk = { id: `chunk-${chunks.length + 1}`, ...create };
        chunks.push(created);
        return created;
      },
    },
  };

  return {
    reset,
    getVersion: (id: string) => versions.find((v) => v.id === id),
    getChunks: (versionId: string) => chunks.filter((c) => c.documentVersionId === versionId),
    prisma: {
      ...prismaLike,
      $transaction: async <T>(fn: (tx: typeof prismaLike) => Promise<T>): Promise<T> =>
        fn(prismaLike),
    } as unknown as IngestionPrisma,
  };
}

class InMemoryQueue implements QueueAdapter {
  public readonly acked: string[] = [];
  public readonly retried: Array<{ id: string; delaySeconds: number }> = [];
  public readonly dlq: Array<{ id: string; reason: string }> = [];

  public async receive(): Promise<QueueMessage[]> {
    return [];
  }

  public async ack(message: QueueMessage): Promise<void> {
    this.acked.push(message.id);
  }

  public async retry(message: QueueMessage, delaySeconds: number): Promise<void> {
    this.retried.push({ id: message.id, delaySeconds });
  }

  public async sendToDlq(message: QueueMessage, reason: string): Promise<void> {
    this.dlq.push({ id: message.id, reason });
  }
}

describe('IngestionProcessor (Parsing, Deduplication, Retries, DLQ & Isolation)', () => {
  const store = createFakeIngestionPrisma();
  let queue: InMemoryQueue;

  beforeEach(() => {
    store.reset();
    queue = new InMemoryQueue();
  });

  it('parses multi-page documents and deduplicates chunks on duplicate message delivery', async () => {
    const storage: WorkerStorageReader = {
      getObjectBytes: async () =>
        Buffer.from('Page 1: Indemnity clause.\fPage 2: Renewal notice 60 days.', 'utf8'),
    };
    const embeddingProvider = new MockAiProvider();
    const processor = new IngestionProcessor({
      prisma: store.prisma,
      storage,
      queue,
      embeddingProvider,
    });

    const message: QueueMessage = {
      id: 'msg-1',
      receiptHandle: 'rcpt-1',
      eventType: 'document.version.uploaded',
      receiveCount: 1,
      payload: {
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        documentVersionId: 'ver-acme-1',
        storageKey: 'workspaces/ws-acme/documents/doc-acme-1/versions/ver-acme-1/msa.txt',
        contentType: 'text/plain',
        sizeBytes: 64,
      },
    };

    expect(await processor.processMessage(message)).toBe('READY');
    expect(store.getVersion('ver-acme-1')?.status).toBe('READY');
    expect(store.getChunks('ver-acme-1')).toHaveLength(2);
    expect(store.getChunks('ver-acme-1')[0].pageNumber).toBe(1);
    expect(store.getChunks('ver-acme-1')[1].pageNumber).toBe(2);

    // At-least-once duplicate delivery must not create duplicate chunks
    expect(await processor.processMessage({ ...message, receiveCount: 2 })).toBe('READY');
    expect(store.getChunks('ver-acme-1')).toHaveLength(2);
    expect(queue.acked).toHaveLength(2);
  });

  it('fails closed on cross-tenant workspace mismatch without mutating target tenant', async () => {
    const storage: WorkerStorageReader = {
      getObjectBytes: async () => Buffer.from('Should never be read', 'utf8'),
    };
    const processor = new IngestionProcessor({ prisma: store.prisma, storage, queue });

    const crossTenantMsg: QueueMessage = {
      id: 'msg-cross',
      receiptHandle: 'rcpt-cross',
      eventType: 'document.version.uploaded',
      receiveCount: 1,
      payload: {
        workspaceId: 'ws-acme',
        documentId: 'doc-globex-1',
        documentVersionId: 'ver-globex-1', // belongs to ws-globex!
        storageKey: 'workspaces/ws-globex/documents/doc-globex-1/versions/ver-globex-1/nda.txt',
        contentType: 'text/plain',
        sizeBytes: 64,
      },
    };

    expect(await processor.processMessage(crossTenantMsg)).toBe('DLQ');
    expect(store.getVersion('ver-globex-1')?.status).toBe('QUEUED');
    expect(store.getChunks('ver-globex-1')).toHaveLength(0);
    expect(queue.dlq[0].reason).toContain('TENANT_MISMATCH');
  });

  it('retries transient storage failures and dead-letters after maxAttempts', async () => {
    const storage: WorkerStorageReader = {
      getObjectBytes: async () => {
        throw new Error('ECONNRESET: temporary storage timeout');
      },
    };
    const processor = new IngestionProcessor({
      prisma: store.prisma,
      storage,
      queue,
      maxAttempts: 3,
    });

    const baseMsg: QueueMessage = {
      id: 'msg-retry',
      receiptHandle: 'rcpt-retry',
      eventType: 'document.version.uploaded',
      receiveCount: 1,
      payload: {
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        documentVersionId: 'ver-acme-1',
        storageKey: 'workspaces/ws-acme/documents/doc-acme-1/versions/ver-acme-1/msa.txt',
        contentType: 'text/plain',
        sizeBytes: 64,
      },
    };

    expect(await processor.processMessage({ ...baseMsg, receiveCount: 1 })).toBe('RETRIED');
    expect(await processor.processMessage({ ...baseMsg, receiveCount: 2 })).toBe('RETRIED');
    expect(queue.retried).toHaveLength(2);

    // 3rd attempt exhausts maxAttempts -> FAILED + DLQ
    expect(await processor.processMessage({ ...baseMsg, receiveCount: 3 })).toBe('DLQ');
    expect(store.getVersion('ver-acme-1')?.status).toBe('FAILED');
    expect(store.getVersion('ver-acme-1')?.failureCategory).toBe('RETRY_EXHAUSTED');
    expect(queue.dlq).toHaveLength(1);
  });

  it('immediately dead-letters permanently invalid formats without retrying', async () => {
    const storage: WorkerStorageReader = {
      getObjectBytes: async () => Buffer.from('not-a-valid-pdf-header', 'utf8'),
    };
    const processor = new IngestionProcessor({ prisma: store.prisma, storage, queue });

    const invalidPdfMsg: QueueMessage = {
      id: 'msg-bad-pdf',
      receiptHandle: 'rcpt-bad-pdf',
      eventType: 'document.version.uploaded',
      receiveCount: 1,
      payload: {
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        documentVersionId: 'ver-acme-bad-pdf',
        storageKey: 'workspaces/ws-acme/documents/doc-acme-1/versions/ver-acme-bad-pdf/bad.pdf',
        contentType: 'application/pdf',
        sizeBytes: 22,
      },
    };

    expect(await processor.processMessage(invalidPdfMsg)).toBe('DLQ');
    expect(queue.retried).toHaveLength(0);
    expect(store.getVersion('ver-acme-bad-pdf')?.status).toBe('FAILED');
    expect(store.getVersion('ver-acme-bad-pdf')?.failureCategory).toBe('PERMANENT_INVALID_FORMAT');
    expect(queue.dlq).toHaveLength(1);
  });

  it('blocks S3 confused-deputy payload where storageKey points to another tenant', async () => {
    let readCalled = false;
    const storage: WorkerStorageReader = {
      getObjectBytes: async () => {
        readCalled = true;
        return Buffer.from('Globex secret contract', 'utf8');
      },
    };
    const processor = new IngestionProcessor({ prisma: store.prisma, storage, queue });

    const confusedDeputyMsg: QueueMessage = {
      id: 'msg-confused',
      receiptHandle: 'rcpt-confused',
      eventType: 'document.version.uploaded',
      receiveCount: 1,
      payload: {
        workspaceId: 'ws-acme',
        documentId: 'doc-acme-1',
        documentVersionId: 'ver-acme-1',
        storageKey: 'workspaces/ws-globex/documents/doc-globex-1/versions/ver-globex-1/nda.txt',
        contentType: 'text/plain',
        sizeBytes: 64,
      },
    };

    expect(await processor.processMessage(confusedDeputyMsg)).toBe('DLQ');
    expect(readCalled).toBe(false);
    expect(store.getChunks('ver-acme-1')).toHaveLength(0);
    expect(queue.dlq[0].reason).toContain('TENANT_MISMATCH');
  });
});
