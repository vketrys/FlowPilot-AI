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

const runBench = process.env.RUN_E2E_DB === '1';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

describe.runIf(runBench)('FlowPilot AI Benchmark Suite (Real PostgreSQL + pgvector)', () => {
  let app: INestApplication;
  let tempStorageDir: string;
  let acmeWorkspaceId = '';
  const createdDocIds: string[] = [];
  const createdRunIds: string[] = [];
  const createdTaskIds: string[] = [];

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
      summary: 'Proposed 1 follow-up task.',
      proposedTasks: [{ title: 'Benchmark Follow-Up Task', description: 'Race safety check' }],
    };
  });

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';
    delete process.env.S3_BUCKET;
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowpilot-bench-'));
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
    if (createdTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: createdTaskIds } } });
    }
    if (createdRunIds.length > 0) {
      await prisma.agentRun.deleteMany({ where: { id: { in: createdRunIds } } });
    }
    if (createdDocIds.length > 0) {
      await prisma.document.deleteMany({ where: { id: { in: createdDocIds } } });
    }
    if (acmeWorkspaceId) {
      await prisma.auditEvent.deleteMany({
        where: {
          workspaceId: acmeWorkspaceId,
          entityId: { in: [...createdRunIds] },
        },
      });
    }
    await app.close();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it('measures ingestion, pgvector RAG latency/hit@1, and 10x approval race safety', async () => {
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

    // 1. Measure upload + worker pgvector ingestion latency (3 documents, 3 pages each)
    const queue = new LocalOutboxQueueAdapter(prisma);
    const storage = new LocalDiskWorkerStorageReader(tempStorageDir);
    const processor = new IngestionProcessor({
      prisma,
      storage,
      queue,
      embeddingProvider: new MockAiProvider(),
    });

    const ingestionTimesMs: number[] = [];
    for (let i = 1; i <= 3; i += 1) {
      const text =
        `Page 1: Contract #${i} Master Agreement.\f` +
        `Page 2: Renewal notice for Contract #${i} is 60 days prior to expiration.\f` +
        `Page 3: Governing law is Delaware.`;

      const t0 = performance.now();
      const initRes = await request(app.getHttpServer())
        .post(`/workspaces/${acmeWorkspaceId}/documents`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: `Bench Contract ${i}`,
          fileName: `bench-${i}.txt`,
          contentType: 'text/plain',
          sizeBytes: Buffer.byteLength(text, 'utf8'),
        })
        .expect(201);

      const { document, version, uploadUrl } = initRes.body as {
        document: { id: string };
        version: { id: string };
        uploadUrl: string;
      };
      createdDocIds.push(document.id);

      const parsedUrl = new URL(uploadUrl);
      await request(app.getHttpServer())
        .put(`${parsedUrl.pathname}${parsedUrl.search}`)
        .set('Content-Type', 'text/plain')
        .send(text)
        .expect(200);

      await request(app.getHttpServer())
        .post(
          `/workspaces/${acmeWorkspaceId}/documents/${document.id}/versions/${version.id}/complete`,
        )
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(201);

      const messages = await queue.receive(10);
      const targetMsg = messages.find((m) => JSON.stringify(m.payload).includes(version.id));
      expect(targetMsg).toBeDefined();
      expect(await processor.processMessage(targetMsg!)).toBe('READY');
      ingestionTimesMs.push(performance.now() - t0);
    }

    // 2. Measure pgvector RAG latency across 10 queries
    const ragTimesMs: number[] = [];
    let ragHits = 0;
    for (let i = 0; i < 10; i += 1) {
      const t0 = performance.now();
      const ragRes = await request(app.getHttpServer())
        .post(`/workspaces/${acmeWorkspaceId}/rag/ask`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          question: 'Page 2: Renewal notice for Contract #1 is 60 days prior to expiration.',
          topK: 3,
        })
        .expect(200);
      ragTimesMs.push(performance.now() - t0);
      if (ragRes.body.grounded === true && ragRes.body.citations.length > 0) {
        ragHits += 1;
      }
    }

    // 3. Measure 10x concurrent approval race safety
    const runRes = await request(app.getHttpServer())
      .post(`/workspaces/${acmeWorkspaceId}/agent/runs`)
      .set('Authorization', `Bearer ${token}`)
      .send({ goal: 'Propose renewal notice task' })
      .expect(201);
    createdRunIds.push((runRes.body as { id: string }).id);
    const proposalId = (runRes.body.proposals[0] as { id: string }).id;

    const raceStart = performance.now();
    const raceResponses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app.getHttpServer())
          .post(`/workspaces/${acmeWorkspaceId}/agent/proposals/${proposalId}/approve`)
          .set('Authorization', `Bearer ${token}`),
      ),
    );
    const raceMs = performance.now() - raceStart;

    const successes = raceResponses.filter((r) => r.status === 200);
    const conflicts = raceResponses.filter((r) => r.status === 409);
    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    const createdTaskId = (successes[0].body.resultJson as { id: string }).id;
    createdTaskIds.push(createdTaskId);

    ingestionTimesMs.sort((a, b) => a - b);
    ragTimesMs.sort((a, b) => a - b);

    const summary = {
      ingestionP50Ms: percentile(ingestionTimesMs, 50),
      ingestionP95Ms: percentile(ingestionTimesMs, 95),
      ragP50Ms: percentile(ragTimesMs, 50),
      ragP95Ms: percentile(ragTimesMs, 95),
      ragGroundedHitRate: ragHits / 10,
      approvalRaceTotalMs: Number(raceMs.toFixed(2)),
      approvalRaceSuccesses: successes.length,
      approvalRaceConflicts: conflicts.length,
    };

    console.log('[BENCHMARK_RESULTS]', JSON.stringify(summary));
  });
});
