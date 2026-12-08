import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DocumentStatus, Role } from '@flowpilot/contracts';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/database/prisma.service';

interface FakeDoc {
  id: string;
  workspaceId: string;
  title: string;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
}

interface FakeVersion {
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
  createdAt: Date;
  updatedAt: Date;
}

interface FakeOutbox {
  id: string;
  workspaceId: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: unknown;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  availableAt: Date;
  publishedAt: Date | null;
  createdAt: Date;
}

function createFakeDocPrisma() {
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
      id: 'user-bob',
      email: 'bob@acme.com',
      name: 'Bob',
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
    { id: 'm2', workspaceId: 'ws-acme', userId: 'user-bob', role: 'MEMBER' },
    { id: 'm3', workspaceId: 'ws-globex', userId: 'user-diana', role: 'VIEWER' },
  ];

  let docs: FakeDoc[] = [];
  let versions: FakeVersion[] = [];
  let outbox: FakeOutbox[] = [];

  const reset = (): void => {
    docs = [];
    versions = [];
    outbox = [];
  };

  const client = {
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
    document: {
      findMany: async ({ where }: { where: { workspaceId: string } }) =>
        docs
          .filter((d) => d.workspaceId === where.workspaceId)
          .map((d) => ({
            ...d,
            versions: versions
              .filter((v) => v.documentId === d.id)
              .sort((a, b) => b.versionNumber - a.versionNumber),
          })),
      findFirst: async ({ where }: { where: { id: string; workspaceId: string } }) => {
        const doc = docs.find((d) => d.id === where.id && d.workspaceId === where.workspaceId);
        if (!doc) return null;
        return {
          ...doc,
          versions: versions
            .filter((v) => v.documentId === doc.id)
            .sort((a, b) => b.versionNumber - a.versionNumber),
        };
      },
      create: async ({
        data,
      }: {
        data: { id: string; workspaceId: string; title: string; createdById: string };
      }) => {
        const created: FakeDoc = { ...data, createdAt: now, updatedAt: now };
        docs.push(created);
        return created;
      },
    },
    documentVersion: {
      findFirst: async ({
        where,
      }: {
        where: { id: string; documentId?: string; workspaceId: string };
      }) =>
        versions.find(
          (v) =>
            v.id === where.id &&
            (where.documentId ? v.documentId === where.documentId : true) &&
            v.workspaceId === where.workspaceId,
        ) ?? null,
      create: async ({
        data,
      }: {
        data: {
          id: string;
          workspaceId: string;
          documentId: string;
          versionNumber: number;
          status: DocumentStatus;
          storageKey: string;
          fileName: string;
          contentType: string;
          sizeBytes: number;
        };
      }) => {
        const created: FakeVersion = {
          ...data,
          checksumSha256: null,
          failureCategory: null,
          errorMessage: null,
          createdAt: now,
          updatedAt: now,
        };
        versions.push(created);
        return created;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; workspaceId: string; status: DocumentStatus };
        data: Partial<FakeVersion>;
      }) => {
        const idx = versions.findIndex(
          (v) =>
            v.id === where.id && v.workspaceId === where.workspaceId && v.status === where.status,
        );
        if (idx < 0) return { count: 0 };
        versions[idx] = { ...versions[idx], ...data, updatedAt: new Date() };
        return { count: 1 };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeVersion> }) => {
        const idx = versions.findIndex((v) => v.id === where.id);
        versions[idx] = { ...versions[idx], ...data, updatedAt: new Date() };
        return versions[idx];
      },
    },
    outboxEvent: {
      create: async ({
        data,
      }: {
        data: {
          workspaceId: string;
          aggregateType: string;
          aggregateId: string;
          eventType: string;
          payload: unknown;
          status: 'PENDING' | 'PUBLISHED' | 'FAILED';
        };
      }) => {
        const evt: FakeOutbox = {
          id: `outbox-${outbox.length + 1}`,
          ...data,
          attempts: 0,
          availableAt: now,
          publishedAt: null,
          createdAt: now,
        };
        outbox.push(evt);
        return evt;
      },
    },
  };

  return {
    reset,
    getOutbox: () => outbox,
    ...client,
    $transaction: async <T>(fn: (tx: typeof client) => Promise<T>): Promise<T> => fn(client),
    $queryRaw: async () => [{ '?column?': 1 }],
  };
}

describe('Documents Upload, Storage Signing & Transactional Outbox (HTTP)', () => {
  let app: INestApplication;
  let tempStorageDir: string;
  const fakePrisma = createFakeDocPrisma();

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';
    delete process.env.S3_BUCKET;
    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flowpilot-storage-'));
    process.env.LOCAL_STORAGE_DIR = tempStorageDir;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .compile();

    app = moduleRef.createNestApplication(undefined, { rawBody: true });
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    fakePrisma.reset();
  });

  afterAll(async () => {
    await app.close();
    await fs.rm(tempStorageDir, { recursive: true, force: true });
  });

  async function loginAs(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email })
      .expect(200);
    return (res.body as { accessToken: string }).accessToken;
  }

  it('rejects VIEWER uploads (403) and invalid MIME types (400)', async () => {
    const dianaToken = await loginAs('diana@globex.com');
    const aliceToken = await loginAs('alice@acme.com');

    await request(app.getHttpServer())
      .post('/workspaces/ws-globex/documents')
      .set('Authorization', `Bearer ${dianaToken}`)
      .send({
        title: 'Viewer Attempt',
        fileName: 'contract.pdf',
        contentType: 'application/pdf',
        sizeBytes: 128,
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/workspaces/ws-acme/documents')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        title: 'Bad MIME',
        fileName: 'script.sh',
        contentType: 'application/x-sh',
        sizeBytes: 128,
      })
      .expect(400);
  });

  it('completes scoped upload, rejects tampered URLs, creates outbox event, and versions reuploads', async () => {
    const bobToken = await loginAs('bob@acme.com');

    const initRes = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/documents')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        title: 'Synthetic MSA',
        fileName: 'synthetic-msa.txt',
        contentType: 'text/plain',
        sizeBytes: 256,
      })
      .expect(201);

    const { document, version, uploadUrl } = initRes.body as {
      document: { id: string };
      version: { id: string; storageKey: string; versionNumber: number };
      uploadUrl: string;
    };

    expect(version.storageKey.startsWith('workspaces/ws-acme/documents/')).toBe(true);
    expect(version.versionNumber).toBe(1);

    // Tampered signature must fail closed (403)
    const parsedUrl = new URL(uploadUrl);
    const tamperedPath = `${parsedUrl.pathname}${parsedUrl.search.replace(/sig=[a-f0-9]+/, 'sig=0000')}`;
    await request(app.getHttpServer())
      .put(tamperedPath)
      .set('Content-Type', 'text/plain')
      .send('Page 1 synthetic contract text')
      .expect(403);

    // Valid signed upload succeeds
    await request(app.getHttpServer())
      .put(`${parsedUrl.pathname}${parsedUrl.search}`)
      .set('Content-Type', 'text/plain')
      .send('Page 1 synthetic contract text')
      .expect(200);

    // Complete upload transitions to QUEUED and writes OutboxEvent
    const completeRes = await request(app.getHttpServer())
      .post(`/workspaces/ws-acme/documents/${document.id}/versions/${version.id}/complete`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({})
      .expect(201);

    expect(completeRes.body.status).toBe('QUEUED');
    expect(fakePrisma.getOutbox()).toHaveLength(1);
    expect(fakePrisma.getOutbox()[0].eventType).toBe('document.version.uploaded');
    expect(fakePrisma.getOutbox()[0].workspaceId).toBe('ws-acme');

    // Reupload creates version 2
    const reuploadRes = await request(app.getHttpServer())
      .post(`/workspaces/ws-acme/documents/${document.id}/versions`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        title: 'Synthetic MSA v2',
        fileName: 'synthetic-msa-v2.txt',
        contentType: 'text/plain',
        sizeBytes: 256,
      })
      .expect(201);

    expect(reuploadRes.body.version.versionNumber).toBe(2);
  });
});
