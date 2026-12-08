import * as dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { createAiProvidersFromEnv } from '@flowpilot/ai';
import { prisma } from '@flowpilot/database';
import { IngestionProcessor } from './ingestion/ingestion.processor.js';
import { initWorkerOpenTelemetry } from './observability/otel.js';
import { LocalOutboxQueueAdapter } from './queue/local-outbox-queue.adapter.js';
import { QueueAdapter } from './queue/queue.types.js';
import { SqsQueueAdapter } from './queue/sqs-queue.adapter.js';
import { createWorkerStorageReader } from './storage/worker-storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
initWorkerOpenTelemetry();

class BackgroundWorker {
  private isRunning = false;
  private pollTimer?: NodeJS.Timeout;

  public async start(): Promise<void> {
    console.log('[FlowPilot Worker] Initializing background worker lifecycle...');

    try {
      await prisma.$queryRaw`SELECT 1`;
      console.log('[FlowPilot Worker] Connected to PostgreSQL persistence store.');
    } catch (error) {
      console.error('[FlowPilot Worker] Database connection error during startup:', error);
      process.exit(1);
    }

    const queue: QueueAdapter = process.env.SQS_QUEUE_URL
      ? new SqsQueueAdapter(process.env.SQS_QUEUE_URL, process.env.SQS_DLQ_URL)
      : new LocalOutboxQueueAdapter(prisma);

    const storage = createWorkerStorageReader();
    const { embeddingProvider, isMock } = createAiProvidersFromEnv();
    const processor = new IngestionProcessor({ prisma, storage, queue, embeddingProvider });

    this.isRunning = true;
    console.log(
      `[FlowPilot Worker] Operational using ${
        process.env.SQS_QUEUE_URL ? 'AWS SQS' : 'Local Outbox Queue'
      } (Embeddings: ${isMock ? 'MockAiProvider' : 'GeminiAiProvider'}).`,
    );

    const pollOnce = async (): Promise<void> => {
      if (!this.isRunning) {
        return;
      }
      try {
        const messages = await queue.receive(5);
        for (const msg of messages) {
          if (!this.isRunning) {
            break;
          }
          const outcome = await processor.processMessage(msg);
          console.log(`[FlowPilot Worker] Processed message ${msg.id} -> ${outcome}`);
        }
      } catch (err) {
        console.error('[FlowPilot Worker] Poll cycle error:', err);
      } finally {
        if (this.isRunning) {
          this.pollTimer = setTimeout(() => void pollOnce(), 2000);
        }
      }
    };

    void pollOnce();

    const shutdownHandler = async (signal: string): Promise<void> => {
      console.log(`[FlowPilot Worker] Received ${signal}. Starting graceful shutdown...`);
      await this.stop();
      process.exit(0);
    };

    process.on('SIGTERM', () => void shutdownHandler('SIGTERM'));
    process.on('SIGINT', () => void shutdownHandler('SIGINT'));
  }

  public async stop(): Promise<void> {
    this.isRunning = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
    }
    await prisma.$disconnect();
    console.log('[FlowPilot Worker] Graceful shutdown completed.');
  }
}

const worker = new BackgroundWorker();
worker.start().catch((err) => {
  console.error('[FlowPilot Worker] Fatal error:', err);
  process.exit(1);
});
