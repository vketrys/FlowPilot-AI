import { describe, expect, it } from 'vitest';
import {
  OutboxPublisherPrisma,
  OutboxSqsPublisher,
  SqsSender,
} from '../src/queue/outbox-sqs.publisher.js';

interface FakeOutboxRow {
  id: string;
  eventType: string;
  payload: unknown;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  availableAt: Date;
  publishedAt: Date | null;
  createdAt: Date;
}

function createFakeOutboxPrisma(initial: FakeOutboxRow[]) {
  const rows = initial.map((r) => ({ ...r }));
  const prisma = {
    outboxEvent: {
      findMany: async () =>
        rows.filter((r) => r.status === 'PENDING' && r.availableAt.getTime() <= Date.now()),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: 'PENDING' };
        data: { status: 'PUBLISHED'; publishedAt: Date };
      }) => {
        const match = rows.find((r) => r.id === where.id && r.status === where.status);
        if (!match) return { count: 0 };
        match.status = data.status;
        match.publishedAt = data.publishedAt;
        return { count: 1 };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          status: 'PENDING';
          publishedAt: null;
          attempts: { increment: number };
          availableAt: Date;
        };
      }) => {
        const match = rows.find((r) => r.id === where.id)!;
        match.status = data.status;
        match.publishedAt = data.publishedAt;
        match.attempts += data.attempts.increment;
        match.availableAt = data.availableAt;
        return match;
      },
    },
  } as unknown as OutboxPublisherPrisma;

  return { rows, prisma };
}

describe('OutboxSqsPublisher', () => {
  it('relays PENDING outbox events to SQS and marks them PUBLISHED', async () => {
    const now = new Date();
    const { rows, prisma } = createFakeOutboxPrisma([
      {
        id: 'evt-1',
        eventType: 'document.version.uploaded',
        payload: { workspaceId: 'ws-acme', documentVersionId: 'ver-1' },
        status: 'PENDING',
        attempts: 0,
        availableAt: now,
        publishedAt: null,
        createdAt: now,
      },
    ]);

    const sent: Array<{ queueUrl: string; body: string }> = [];
    const sender: SqsSender = {
      send: async (queueUrl, body) => {
        sent.push({ queueUrl, body });
      },
    };

    const publisher = new OutboxSqsPublisher(
      prisma,
      'https://sqs.us-east-1.amazonaws.com/1/q',
      sender,
    );
    const count = await publisher.publishPendingBatch();

    expect(count).toBe(1);
    expect(sent).toHaveLength(1);
    expect(rows[0].status).toBe('PUBLISHED');
    expect(rows[0].publishedAt).toBeInstanceOf(Date);
  });

  it('reverts outbox row to PENDING with backoff if SQS send fails', async () => {
    const now = new Date();
    const { rows, prisma } = createFakeOutboxPrisma([
      {
        id: 'evt-2',
        eventType: 'document.version.uploaded',
        payload: { workspaceId: 'ws-acme', documentVersionId: 'ver-2' },
        status: 'PENDING',
        attempts: 0,
        availableAt: now,
        publishedAt: null,
        createdAt: now,
      },
    ]);

    const failingSender: SqsSender = {
      send: async () => {
        throw new Error('SQS unavailable');
      },
    };

    const publisher = new OutboxSqsPublisher(
      prisma,
      'https://sqs.us-east-1.amazonaws.com/1/q',
      failingSender,
    );
    const count = await publisher.publishPendingBatch();

    expect(count).toBe(0);
    expect(rows[0].status).toBe('PENDING');
    expect(rows[0].attempts).toBe(1);
    expect(rows[0].publishedAt).toBeNull();
  });
});
