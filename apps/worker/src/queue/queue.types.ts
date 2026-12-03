export interface QueueMessage {
  readonly id: string;
  readonly receiptHandle: string;
  readonly eventType: string;
  readonly payload: unknown;
  readonly receiveCount: number;
}

export interface QueueAdapter {
  receive(maxMessages?: number): Promise<QueueMessage[]>;
  ack(message: QueueMessage): Promise<void>;
  retry(message: QueueMessage, delaySeconds: number): Promise<void>;
  sendToDlq(message: QueueMessage, reason: string): Promise<void>;
}
