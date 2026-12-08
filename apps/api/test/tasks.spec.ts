import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Role, TaskStatus } from '@flowpilot/contracts';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/database/prisma.service';

interface FakeTask {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  createdById: string;
  assigneeId: string | null;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function createFakeTaskPrisma() {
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
      id: 'user-charlie',
      email: 'charlie@globex.com',
      name: 'Charlie',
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
    { id: 'm3', workspaceId: 'ws-globex', userId: 'user-charlie', role: 'OWNER' },
    { id: 'm4', workspaceId: 'ws-globex', userId: 'user-diana', role: 'VIEWER' },
  ];

  let tasks: FakeTask[] = [];
  const resetTasks = (): void => {
    tasks = [
      {
        id: 'task-acme-1',
        workspaceId: 'ws-acme',
        title: 'Acme Initial Task',
        description: null,
        status: 'TODO',
        createdById: 'user-alice',
        assigneeId: 'user-bob',
        dueDate: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'task-globex-1',
        workspaceId: 'ws-globex',
        title: 'Globex Secret Task',
        description: null,
        status: 'IN_PROGRESS',
        createdById: 'user-charlie',
        assigneeId: null,
        dueDate: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
  };
  resetTasks();

  return {
    resetTasks,
    user: {
      findUnique: async ({ where }: { where: { email: string } }) =>
        users.find((u) => u.email === where.email) ?? null,
    },
    workspace: {
      findUnique: async () => null,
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
    task: {
      findMany: async ({ where }: { where: { workspaceId: string; status?: TaskStatus } }) =>
        tasks.filter(
          (t) =>
            t.workspaceId === where.workspaceId &&
            (where.status ? t.status === where.status : true),
        ),
      findFirst: async ({ where }: { where: { id: string; workspaceId: string } }) =>
        tasks.find((t) => t.id === where.id && t.workspaceId === where.workspaceId) ?? null,
      create: async ({
        data,
      }: {
        data: {
          workspaceId: string;
          title: string;
          description: string | null;
          status: TaskStatus;
          createdById: string;
          assigneeId: string | null;
          dueDate: Date | null;
        };
      }) => {
        const created: FakeTask = {
          id: `task-${tasks.length + 1}`,
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        tasks.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FakeTask> }) => {
        const idx = tasks.findIndex((t) => t.id === where.id);
        tasks[idx] = { ...tasks[idx], ...data, updatedAt: new Date() };
        return tasks[idx];
      },
      delete: async ({ where }: { where: { id: string } }) => {
        const idx = tasks.findIndex((t) => t.id === where.id);
        const [removed] = tasks.splice(idx, 1);
        return removed;
      },
    },
    $queryRaw: async () => [{ '?column?': 1 }],
  };
}

describe('Tasks CRUD, Workspace Isolation & RBAC (HTTP)', () => {
  let app: INestApplication;
  const fakePrisma = createFakeTaskPrisma();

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
    fakePrisma.resetTasks();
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

  it('rejects unauthenticated task requests (401)', async () => {
    await request(app.getHttpServer()).get('/workspaces/ws-acme/tasks').expect(401);
  });

  it('prevents cross-tenant access and IDOR across workspaces', async () => {
    const aliceToken = await loginAs('alice@acme.com');

    // Alice cannot access Globex workspace tasks
    await request(app.getHttpServer())
      .get('/workspaces/ws-globex/tasks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(403);

    // Alice cannot fetch Globex taskId via Acme workspace route (404)
    await request(app.getHttpServer())
      .get('/workspaces/ws-acme/tasks/task-globex-1')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);

    // Alice cannot delete Globex taskId via Acme workspace route (404)
    await request(app.getHttpServer())
      .delete('/workspaces/ws-acme/tasks/task-globex-1')
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(404);
  });

  it('enforces VIEWER read-only and OWNER/ADMIN-only deletion RBAC', async () => {
    const dianaToken = await loginAs('diana@globex.com'); // VIEWER
    const bobToken = await loginAs('bob@acme.com'); // MEMBER
    const aliceToken = await loginAs('alice@acme.com'); // OWNER

    // VIEWER can list tasks
    const listRes = await request(app.getHttpServer())
      .get('/workspaces/ws-globex/tasks')
      .set('Authorization', `Bearer ${dianaToken}`)
      .expect(200);
    expect(listRes.body).toHaveLength(1);

    // VIEWER cannot create, update, or delete
    await request(app.getHttpServer())
      .post('/workspaces/ws-globex/tasks')
      .set('Authorization', `Bearer ${dianaToken}`)
      .send({ title: 'Unauthorized task' })
      .expect(403);

    await request(app.getHttpServer())
      .patch('/workspaces/ws-globex/tasks/task-globex-1')
      .set('Authorization', `Bearer ${dianaToken}`)
      .send({ status: 'DONE' })
      .expect(403);

    await request(app.getHttpServer())
      .delete('/workspaces/ws-globex/tasks/task-globex-1')
      .set('Authorization', `Bearer ${dianaToken}`)
      .expect(403);

    // MEMBER can create and update, but CANNOT delete
    const createdRes = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/tasks')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ title: 'Review Clause 8' })
      .expect(201);
    const createdId = (createdRes.body as { id: string }).id;

    const updatedRes = await request(app.getHttpServer())
      .patch(`/workspaces/ws-acme/tasks/${createdId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    expect(updatedRes.body.status).toBe('IN_PROGRESS');

    await request(app.getHttpServer())
      .delete(`/workspaces/ws-acme/tasks/${createdId}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .expect(403);

    // OWNER can delete
    await request(app.getHttpServer())
      .delete(`/workspaces/ws-acme/tasks/${createdId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .expect(200);
  });

  it('rejects invalid payloads with 400 validation error', async () => {
    const aliceToken = await loginAs('alice@acme.com');

    const res = await request(app.getHttpServer())
      .post('/workspaces/ws-acme/tasks')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ title: '   ' })
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
