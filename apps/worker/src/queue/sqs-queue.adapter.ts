import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SQSClient,
} from '@aws-sdk/client-sqs';
import { QueueAdapter, QueueMessage } from './queue.types.js';

export class SqsQueueAdapter implements QueueAdapter {
  private readonly client: SQSClient;

  constructor(
    private readonly queueUrl: string,
    private readonly dlqUrl?: string,
    region?: string,
  ) {
    this.client = new SQSClient({
      region: region || process.env.AWS_REGION || 'us-east-1',
    });
  }

  public async receive(maxMessages = 5): Promise<QueueMessage[]> {
    const response = await this.client.send(
      new ReceiveMessageCommand({
        QueueUrl: this.queueUrl,
        MaxNumberOfMessages: Math.min(Math.max(maxMessages, 1), 10),
        WaitTimeSeconds: 5,
        MessageSystemAttributeNames: ['ApproximateReceiveCount'],
      }),
    );

    const messages = response.Messages ?? [];
    return messages
      .filter(
        (m): m is Required<Pick<typeof m, 'MessageId' | 'ReceiptHandle' | 'Body'>> & typeof m =>
          Boolean(m.MessageId && m.ReceiptHandle && m.Body),
      )
      .map((m) => {
        const receiveCount = Number(m.Attributes?.ApproximateReceiveCount ?? '1');
        try {
          const parsed = JSON.parse(m.Body) as { eventType?: string; payload?: unknown };
          return {
            id: m.MessageId,
            receiptHandle: m.ReceiptHandle,
            eventType: parsed.eventType || 'document.version.uploaded',
            payload: parsed.payload ?? parsed,
            receiveCount: Number.isFinite(receiveCount) ? receiveCount : 1,
          };
        } catch {
          return {
            id: m.MessageId,
            receiptHandle: m.ReceiptHandle,
            eventType: 'invalid.json',
            payload: null,
            receiveCount: Number.isFinite(receiveCount) ? receiveCount : 1,
          };
        }
      });
  }

  public async ack(message: QueueMessage): Promise<void> {
    await this.client.send(
      new DeleteMessageCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: message.receiptHandle,
      }),
    );
  }

  public async retry(message: QueueMessage, delaySeconds: number): Promise<void> {
    await this.client.send(
      new ChangeMessageVisibilityCommand({
        QueueUrl: this.queueUrl,
        ReceiptHandle: message.receiptHandle,
        VisibilityTimeout: Math.max(1, Math.min(delaySeconds, 43200)),
      }),
    );
  }

  public async sendToDlq(message: QueueMessage, reason: string): Promise<void> {
    if (this.dlqUrl) {
      await this.client.send(
        new SendMessageCommand({
          QueueUrl: this.dlqUrl,
          MessageBody: JSON.stringify({
            originalMessageId: message.id,
            eventType: message.eventType,
            payload: message.payload,
            reason,
            deadLetteredAt: new Date().toISOString(),
          }),
        }),
      );
    }
    await this.ack(message);
  }
}
