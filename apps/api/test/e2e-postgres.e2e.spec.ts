import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MockAiProvider } from '@flowpilot/ai';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  // Load .env before @flowpilot/database initializes PrismaClient
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require('path');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('dotenv').config({ path: nodePath.resolve(process.cwd(), '../../.env') });
});

import { prisma } from '@flowpilot/database';
import { TEXT_GENERATION_PROVIDER } from '../src/ai/ai.types';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/http-exception.filter';
import { IngestionProcessor } from '../../../apps/worker/src/ingestion/ingestion.processor';
import { LocalOutboxQueueAdapter } from '../../../apps/worker/src/queue/local-outbox-queue.adapter';
import { LocalDiskWorkerStorageReader } from '../../../apps/worker/src/storage/worker-storage';

const runE2eDb = process.env.RUN_E2E_DB === '1';

describe.runIf(runE2eDb)('Full End-to-End Flow against Real PostgreSQL + pgvector', () => {
  let app: INestApplication;
  let tempStorageDir: string;
  let createdDocId: string | null = null;
  let createdRunId: string | null = null;
  let createdTaskId: string | null = null;
  let acmeWorkspaceId = '';

  // Deterministic MockAiProvider that adapts to RAG vs Agent prompt
  const mockTextProvider = new MockAiProvider((prompt) => {
    if (prompt.includes('User Question:')) {
      const match = prompt.match(/documentId=([a-zA-Z0-9-]+)/);
      const docId = match?.[1] ?? 'unknown';
      return {
        answer: 'Renewal notice must be provided at least 60 days prior to expiration.',
        grounded: true,
        citedPages: [{ documentId: docId, pageNumber: 2 }],
      };
    }
    return {
      summary: 'Proposed 1 follow-up task based on Section 4.2.',
      proposedTasks: [
        {
          title: 'E2E: Send 60-day renewal notice',
          description: 'Follow up on synthetic contract Section 4.2.',
        },
      ],
    };
  });

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';
    delete process.env.S3_BUCKET;
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowpilot-e2e-'));
    process.env.LOCAL_STORAGE_DIR = tempStorageDir;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(TEXT_GENERATION_PROVIDER)
      .useValue(mockTextProvider)
      .compile();

    app = moduleRef.createNestApplication(undefined, { rawBody: true });
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    // Clean up E2E rows from seeded DB
    if (createdTaskId) {
      await prisma.task.deleteMany({ where: { id: createdTaskId } });
    }
    if (createdRunId) {
      await prisma.agentRun.deleteMany({ where: { id: createdRunId } });
    }
    if (createdDocId) {
      await prisma.document.deleteMany({ where: { id: createdDocId } });
    }
    if (acmeWorkspaceId) {
      await prisma.auditEvent.deleteMany({
        where: {
          workspaceId: acmeWorkspaceId,
          entityId: { in: [createdRunId ?? '', createdTaskId ?? ''].filter(Boolean) },
        },
      });
    }
    await app.close();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it('executes upload -> worker ingestion -> pgvector RAG -> agent proposal -> approval -> 1 task + audit', async () => {
    // 1. Login as seeded Alice (OWNER of Acme Corp)
    const loginRes = await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email: 'alice@acme.com' })
      .expect(200);
    const token = (loginRes.body as { accessToken: string }).accessToken;

    const wsRes = await request(app.getHttpServer())
      .get('/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    acmeWorkspaceId = (wsRes.body as Array<{ id: string; slug: string }>).find(
      (w) => w.slug === 'acme-corp',
    )!.id;

    // 2. Initiate scoped document upload
    const contractText =
      'Page 1: Master Services Agreement between Acme Corp and Synthetic Vendor.\f' +
      'Page 2: Renewal notice must be provided at least 60 days prior to expiration.';

    const initRes = await request(app.getHttpServer())
      .post(`/workspaces/${acmeWorkspaceId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'E2E Synthetic MSA',
        fileName: 'e2e-msa.txt',
        contentType: 'text/plain',
        sizeBytes: Buffer.byteLength(contractText, 'utf8'),
      })
      .expect(201);

    const { document, version, uploadUrl } = initRes.body as {
      document: { id: string };
      version: { id: string };
      uploadUrl: string;
    };
    createdDocId = document.id;

    // 3. Upload signed payload & complete upload (writes OutboxEvent atomically)
    const parsedUpload = new URL(uploadUrl);
    await request(app.getHttpServer())
      .put(`${parsedUpload.pathname}${parsedUpload.search}`)
      .set('Content-Type', 'text/plain')
      .send(contractText)
      .expect(200);

    const completeRes = await request(app.getHttpServer())
      .post(
        `/workspaces/${acmeWorkspaceId}/documents/${document.id}/versions/${version.id}/complete`,
      )
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    expect(completeRes.body.status).toBe('QUEUED');

    // 4. Worker processes real OutboxEvent, embeds chunks, and writes pgvector embeddings
    const queue = new LocalOutboxQueueAdapter(prisma);
    const storage = new LocalDiskWorkerStorageReader(tempStorageDir);
    const processor = new IngestionProcessor({
      prisma,
      storage,
      queue,
      embeddingProvider: new MockAiProvider(),
    });

    const messages = await queue.receive(10);
    const targetMsg = messages.find((m) => JSON.stringify(m.payload).includes(version.id));
    expect(targetMsg).toBeDefined();
    expect(await processor.processMessage(targetMsg!)).toBe('READY');

    // 5. Query real pgvector HNSW search via RAG endpoint
    const ragRes = await request(app.getHttpServer())
      .post(`/workspaces/${acmeWorkspaceId}/rag/ask`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        question: 'Page 2: Renewal notice must be provided at least 60 days prior to expiration.',
        topK: 3,
      })
      .expect(200);

    expect(ragRes.body.grounded).toBe(true);
    expect(ragRes.body.citations[0].documentId).toBe(document.id);
    expect(ragRes.body.citations[0].pageNumber).toBe(2);

    // 6. Agent run proposes follow-up task (PENDING_APPROVAL)
    const runRes = await request(app.getHttpServer())
      .post(`/workspaces/${acmeWorkspaceId}/agent/runs`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        goal: 'Page 2: Renewal notice must be provided at least 60 days prior to expiration.',
      })
      .expect(201);

    createdRunId = (runRes.body as { id: string }).id;
    const proposalId = (runRes.body.proposals[0] as { id: string }).id;

    // 7. Human approves proposal -> creates 1 task + audit event
    const approveRes = await request(app.getHttpServer())
      .post(`/workspaces/${acmeWorkspaceId}/agent/proposals/${proposalId}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(approveRes.body.status).toBe('EXECUTED');
    createdTaskId = (approveRes.body.resultJson as { id: string }).id;
    expect(createdTaskId).toBeTruthy();

    // 8. Verify audit trail recorded execution
    const auditRes = await request(app.getHttpServer())
      .get(`/workspaces/${acmeWorkspaceId}/audit-events`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const executedAudit = (auditRes.body as Array<{ eventType: string; entityId: string }>).find(
      (a) => a.eventType === 'proposal.approved_and_executed' && a.entityId === proposalId,
    );
    expect(executedAudit).toBeDefined();
  });
});
