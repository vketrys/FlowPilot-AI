import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Role } from '@flowpilot/contracts';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/database/prisma.service';

interface FakeUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface FakeWorkspace {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

interface FakeMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  joinedAt: Date;
  updatedAt: Date;
}

function createFakePrisma() {
  const now = new Date('2026-12-01T00:00:00Z');
  const users: FakeUser[] = [
    {
      id: 'user-alice',
      email: 'alice@acme.com',
      name: 'Alice Acme',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'user-bob',
      email: 'bob@acme.com',
      name: 'Bob Acme',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'user-charlie',
      email: 'charlie@globex.com',
      name: 'Charlie Globex',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'user-diana',
      email: 'diana@globex.com',
      name: 'Diana Globex',
      avatarUrl: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const workspaces: FakeWorkspace[] = [
    { id: 'ws-acme', name: 'Acme Corp', slug: 'acme-corp', createdAt: now, updatedAt: now },
    { id: 'ws-globex', name: 'Globex Ltd', slug: 'globex-ltd', createdAt: now, updatedAt: now },
  ];

  let memberships: FakeMembership[] = [];

  const resetMemberships = (): void => {
    memberships = [
      {
        id: 'mem-1',
        workspaceId: 'ws-acme',
        userId: 'user-alice',
        role: 'OWNER',
        joinedAt: now,
        updatedAt: now,
      },
      {
        id: 'mem-2',
        workspaceId: 'ws-acme',
        userId: 'user-bob',
        role: 'MEMBER',
        joinedAt: now,
        updatedAt: now,
      },
      {
        id: 'mem-3',
        workspaceId: 'ws-globex',
        userId: 'user-charlie',
        role: 'OWNER',
        joinedAt: now,
        updatedAt: now,
      },
      {
        id: 'mem-4',
        workspaceId: 'ws-globex',
        userId: 'user-diana',
        role: 'VIEWER',
        joinedAt: now,
        updatedAt: now,
      },
    ];
  };

  resetMemberships();

  return {
    resetMemberships,
    user: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        users.find((u) => u.email === where.email) ?? null,
    },
    workspace: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        workspaces.find((w) => w.id === where.id) ?? null,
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
      findMany: async ({ where }: { where: { userId?: string; workspaceId?: string } }) => {
        return memberships
          .filter((m) => {
            if (where.userId && m.userId !== where.userId) return false;
            if (where.workspaceId && m.workspaceId !== where.workspaceId) return false;
            return true;
          })
          .map((m) => ({
            ...m,
            workspace: workspaces.find((w) => w.id === m.workspaceId)!,
            user: users.find((u) => u.id === m.userId)!,
          }));
      },
      create: async ({ data }: { data: { workspaceId: string; userId: string; role: Role } }) => {
        const created: FakeMembership = {
          id: `mem-${memberships.length + 1}`,
          workspaceId: data.workspaceId,
          userId: data.userId,
          role: data.role,
          joinedAt: now,
          updatedAt: now,
        };
        memberships.push(created);
        return {
          ...created,
          user: users.find((u) => u.id === data.userId)!,
        };
      },
    },
    $queryRaw: async () => [{ '?column?': 1 }],
  };
}

describe('Auth, Workspace Tenancy & RBAC (HTTP)', () => {
  let app: INestApplication;
  const fakePrisma = createFakePrisma();

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_DEV_AUTH = 'true';
    process.env.OIDC_DEV_SECRET = 'test-only-secret-at-least-32-characters-long';
    fakePrisma.resetMemberships();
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

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app.getHttpServer()).get('/workspaces').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('blocks dev-login in production, when ALLOW_DEV_AUTH is unset, or when NODE_ENV is unset', async () => {
    process.env.NODE_ENV = 'production';
    await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email: 'alice@acme.com' })
      .expect(403);

    process.env.NODE_ENV = 'test';
    delete process.env.ALLOW_DEV_AUTH;
    await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email: 'alice@acme.com' })
      .expect(403);

    delete process.env.NODE_ENV;
    process.env.ALLOW_DEV_AUTH = 'true';
    await request(app.getHttpServer())
      .post('/auth/dev-login')
      .send({ email: 'alice@acme.com' })
      .expect(403);
  });

  it('isolates workspaces per user and blocks cross-tenant access (403)', async () => {
    const aliceToken = await loginAs('alice@acme.com');

    const listRes = await request(app.getHttpServer())
      .get('/workspaces')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);

    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].id).toBe('ws-acme');
    expect(listRes.body[0].role).toBe('OWNER');

    // Alice tries to read Globex Ltd (cross-tenant IDOR attempt)
    await request(app.getHttpServer())
      .get('/workspaces/ws-globex')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/workspaces/ws-globex/members')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);
  });

  it('enforces RBAC on member management endpoints', async () => {
    const bobToken = await loginAs('bob@acme.com'); // MEMBER in Acme
    const dianaToken = await loginAs('diana@globex.com'); // VIEWER in Globex
    const aliceToken = await loginAs('alice@acme.com'); // OWNER in Acme

    // MEMBER cannot add members
    await request(app.getHttpServer())
      .post('/workspaces/ws-acme/members')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ email: 'diana@globex.com', role: 'MEMBER' })
      .expect(403);

    // VIEWER cannot add members
    await request(app.getHttpServer())
      .post('/workspaces/ws-globex/members')
      .set('Authorization', `Bearer ${dianaToken}`)
      .send({ email: 'alice@acme.com', role: 'MEMBER' })
      .expect(403);

    // OWNER can add a member
    const addRes = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/members')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ email: 'diana@globex.com', role: 'VIEWER' })
      .expect(201);

    expect(addRes.body.workspaceId).toBe('ws-acme');
    expect(addRes.body.role).toBe('VIEWER');
  });
});
