import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import * as fs from 'fs/promises';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface WorkerStorageReader {
  getObjectBytes(storageKey: string): Promise<Buffer>;
}

export class S3WorkerStorageReader implements WorkerStorageReader {
  private readonly client: S3Client;

  constructor(
    private readonly bucket: string,
    region?: string,
  ) {
    this.client = new S3Client({
      region: region || process.env.AWS_REGION || 'us-east-1',
    });
  }

  public async getObjectBytes(storageKey: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
      }),
    );

    if (!res.Body) {
      throw new Error(`Empty S3 body for key ${storageKey}`);
    }

    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
}

export class LocalDiskWorkerStorageReader implements WorkerStorageReader {
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(
      rootDir ||
        process.env.LOCAL_STORAGE_DIR ||
        path.resolve(__dirname, '../../../../.local-storage'),
    );
  }

  public async getObjectBytes(storageKey: string): Promise<Buffer> {
    const normalized = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
    const resolved = path.resolve(this.rootDir, normalized);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error('Invalid storage key path');
    }
    return fs.readFile(resolved);
  }
}

export function createWorkerStorageReader(): WorkerStorageReader {
  if (process.env.S3_BUCKET) {
    return new S3WorkerStorageReader(process.env.S3_BUCKET);
  }
  return new LocalDiskWorkerStorageReader();
}
