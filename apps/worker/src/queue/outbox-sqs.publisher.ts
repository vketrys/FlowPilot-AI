import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { PrismaClient } from '@flowpilot/database';

export type OutboxPublisherPrisma = Pick<PrismaClient, 'outboxEvent'>;

export interface SqsSender {
  send(queueUrl: string, body: string): Promise<void>;
}

export class AwsSqsSender implements SqsSender {
  private readonly client: SQSClient;

  constructor(region?: string) {
    this.client = new SQSClient({
      region: region || process.env.AWS_REGION || 'us-east-1',
    });
  }

  public async send(queueUrl: string, body: string): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: body,
      }),
    );
  }
}

export class OutboxSqsPublisher {
  private readonly sender: SqsSender;

  constructor(
    private readonly prisma: OutboxPublisherPrisma,
    private readonly queueUrl: string,
    sender?: SqsSender,
  ) {
    this.sender = sender ?? new AwsSqsSender();
  }

  public async publishPendingBatch(batchSize = 10): Promise<number> {
    const now = new Date();
    const pending = await this.prisma.outboxEvent.findMany({
      where: {
        status: 'PENDING',
        availableAt: { lte: now },
      },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });

    let publishedCount = 0;

    for (const evt of pending) {
      // Atomic claim to prevent duplicate relay across concurrent publisher instances
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: {
          id: evt.id,
          status: 'PENDING',
        },
        data: {
          status: 'PUBLISHED',
          publishedAt: new Date(),
        },
      });

      if (claimed.count !== 1) {
        continue;
      }

      try {
        await this.sender.send(
          this.queueUrl,
          JSON.stringify({
            outboxEventId: evt.id,
            eventType: evt.eventType,
            payload: evt.payload,
          }),
        );
        publishedCount += 1;
      } catch {
        // Revert to PENDING with backoff on SQS publish failure
        await this.prisma.outboxEvent.update({
          where: { id: evt.id },
          data: {
            status: 'PENDING',
            publishedAt: null,
            attempts: { increment: 1 },
            availableAt: new Date(Date.now() + 5_000),
          },
        });
      }
    }

    return publishedCount;
  }
}
