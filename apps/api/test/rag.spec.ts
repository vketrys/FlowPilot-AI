import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MockAiProvider } from '@flowpilot/ai';
import { Role } from '@flowpilot/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TEXT_GENERATION_PROVIDER } from '../src/ai/ai.types';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/database/prisma.service';
import {
  RetrievedChunk,
  SearchSimilarChunksParams,
  VECTOR_SEARCH_REPOSITORY,
  VectorSearchRepository,
} from '../src/rag/vector-search.repository';

function createFakeRagPrisma() {
  const now = new Date('2026-12-01T00:00:00Z');
  const users = [
    {
      id: 'user-alice',
      email: 'alice@acme.com',
      name: 'Alice',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'user-diana',
      email: 'diana@globex.com',
      name: 'Diana',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
  const memberships: Array<{ id: string; workspaceId: string; userId: string; role: Role }> = [
    { id: 'm1', workspaceId: 'ws-acme', userId: 'user-alice', role: 'OWNER' },
    { id: 'm2', workspaceId: 'ws-globex', userId: 'user-diana', role: 'VIEWER' },
  ];

  let dailyTokenLimit = 100_000;
  let usageLogs: Array<{
    workspaceId: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    createdAt: Date;
  }> = [];

  return {
    reset: () => {
      dailyTokenLimit = 100_000;
      usageLogs = [];
    },
    setDailyTokenLimit: (limit: number) => {
      dailyTokenLimit = limit;
    },
    getUsageLogs: () => usageLogs,
    user: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        users.find((u) => u.email === where.email) ?? null,
    },
    workspaceMember: {
      findUnique: async ({
        where,
      }: {
        where: { workspaceId_userId: { workspaceId: string; userId: string } };
      }) =>
        memberships.find(
          (m) =>
            m.workspaceId === where.workspaceId_userId.workspaceId &&
            m.userId === where.workspaceId_userId.userId,
        ) ?? null,
    },
    workspaceAiBudget: {
      findUnique: async ({ where }: { where: { workspaceId: string } }) => ({
        workspaceId: where.workspaceId,
        dailyTokenLimit,
        monthlyBudgetUsd: 5.0,
      }),
    },
    aiUsageLog: {
      findMany: async ({ where }: { where: { workspaceId: string } }) =>
        usageLogs.filter((l) => l.workspaceId === where.workspaceId),
      create: async ({
        data,
      }: {
        data: {
          workspaceId: string;
          inputTokens: number;
          outputTokens: number;
          estimatedCostUsd: number;
        };
      }) => {
        usageLogs.push({ ...data, createdAt: new Date() });
        return data;
      },
    },
    $queryRaw: async () => [{ '?column?': 1 }],
  };
}

describe('RAG Q&A, Cross-Tenant Isolation, Citations & Budget Guardrails (HTTP)', () => {
  let app: INestApplication;
  const fakePrisma = createFakeRagPrisma();

  const storedChunks: RetrievedChunk[] = [
    {
      chunkId: 'chunk-acme-1',
      workspaceId: 'ws-acme',
      documentId: 'doc-acme-msa',
      documentTitle: 'Acme MSA 2026',
      pageNumber: 4,
      content: 'Renewal notice must be provided at least 60 days prior to expiration.',
      score: 0.94,
    },
    {
      chunkId: 'chunk-globex-1',
      workspaceId: 'ws-globex',
      documentId: 'doc-globex-nda',
      documentTitle: 'Globex Secret NDA',
      pageNumber: 2,
      content: 'Globex confidential penalty is $999,999.',
      score: 0.98,
    },
  ];

  const fakeVectorRepo: VectorSearchRepository = {
    searchSimilarChunks: async (params: SearchSimilarChunksParams) =>
      storedChunks.filter((c) => c.workspaceId === params.workspaceId).slice(0, params.topK),
  };

  // Mock LLM tries to cite BOTH a valid Acme page AND a fabricated/cross-tenant Globex page
  const mockTextProvider = new MockAiProvider(() => ({
    answer: 'Renewal notice is 60 days prior to expiration.',
    grounded: true,
    citedPages: [
      { documentId: 'doc-acme-msa', pageNumber: 4 },
      { documentId: 'doc-globex-nda', pageNumber: 2 },
    ],
  }));

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .overrideProvider(VECTOR_SEARCH_REPOSITORY)
      .useValue(fakeVectorRepo)
      .overrideProvider(TEXT_GENERATION_PROVIDER)
      .useValue(mockTextProvider)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    fakePrisma.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email })
      .expect(200);
    return (res.body as { accessToken: string }).accessToken;
  }

  it('rejects unauthenticated (401) and cross-tenant (403) RAG queries', async () => {
    await request(app.getHttpServer())
      .post('/workspaces/ws-acme/rag/ask')
      .send({ question: 'What is the renewal notice?' })
      .expect(401);

    const aliceToken = await loginAs('alice@acme.com');
    await request(app.getHttpServer())
      .post('/workspaces/ws-globex/rag/ask')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ question: 'What is the Globex penalty?' })
      .expect(403);
  });

  it('returns grounded answer, strips cross-tenant/fabricated citations, and logs usage', async () => {
    const aliceToken = await loginAs('alice@acme.com');

    const res = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/rag/ask')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ question: 'What is the renewal notice period?' })
      .expect(200);

    expect(res.body.grounded).toBe(true);
    expect(res.body.citations).toHaveLength(1);
    expect(res.body.citations[0].documentId).toBe('doc-acme-msa');
    expect(res.body.citations[0].pageNumber).toBe(4);
    expect(fakePrisma.getUsageLogs()).toHaveLength(2); // embed + ask
  });

  it('fails closed with 429 when workspace AI budget is exceeded', async () => {
    const aliceToken = await loginAs('alice@acme.com');
    fakePrisma.setDailyTokenLimit(100); // below 2000 estimated tokens

    const res = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/rag/ask')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ question: 'What is the renewal notice?' })
      .expect(429);

    expect(res.body.error.code).toBe('AI_BUDGET_EXCEEDED');
  });
});
