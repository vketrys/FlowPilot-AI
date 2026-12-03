import { PrismaClient } from '@flowpilot/database';
import { QueueAdapter, QueueMessage } from './queue.types.js';

export type OutboxPrisma = Pick<PrismaClient, 'outboxEvent'>;

export class LocalOutboxQueueAdapter implements QueueAdapter {
  constructor(private readonly prisma: OutboxPrisma) {}

  public async receive(maxMessages = 5): Promise<QueueMessage[]> {
    const now = new Date();
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        status: 'PENDING',
        availableAt: { lte: now },
      },
      orderBy: { createdAt: 'asc' },
      take: maxMessages,
    });

    return events.map((evt) => ({
      id: evt.id,
      receiptHandle: evt.id,
      eventType: evt.eventType,
      payload: evt.payload,
      receiveCount: evt.attempts + 1,
    }));
  }

  public async ack(message: QueueMessage): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id: message.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    });
  }

  public async retry(message: QueueMessage, delaySeconds: number): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id: message.id },
      data: {
        attempts: { increment: 1 },
        availableAt: new Date(Date.now() + delaySeconds * 1000),
      },
    });
  }

  public async sendToDlq(message: QueueMessage, _reason: string): Promise<void> {
    await this.prisma.outboxEvent.update({
      where: { id: message.id },
      data: {
        status: 'FAILED',
        attempts: { increment: 1 },
      },
    });
  }
}
