export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export interface ScopedKeyParams {
  readonly workspaceId: string;
  readonly documentId: string;
  readonly versionId: string;
  readonly fileName: string;
}

export interface PresignedUploadParams {
  readonly storageKey: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly expiresInSeconds?: number;
}

export interface PresignedUploadResult {
  readonly uploadUrl: string;
  readonly expiresAt: string;
}

export interface HeadObjectResult {
  readonly exists: boolean;
  readonly contentLength?: number;
}

export interface StorageProvider {
  buildScopedKey(params: ScopedKeyParams): string;
  createPresignedUpload(params: PresignedUploadParams): Promise<PresignedUploadResult>;
  headObject(storageKey: string): Promise<HeadObjectResult>;
  getObjectBytes(storageKey: string): Promise<Buffer>;
}

export function buildWorkspaceScopedStorageKey(params: ScopedKeyParams): string {
  const safeFileName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `workspaces/${params.workspaceId}/documents/${params.documentId}/versions/${params.versionId}/${safeFileName}`;
}
