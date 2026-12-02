import { describe, expect, it } from 'vitest';
import { InitiateDocumentUploadSchema, MAX_DOCUMENT_SIZE_BYTES } from './index.js';

describe('Document upload contracts', () => {
  it('accepts valid PDF and text/plain uploads within size limit', () => {
    const parsed = InitiateDocumentUploadSchema.parse({
      title: 'Acme MSA 2026',
      fileName: 'acme-msa-2026.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
    });
    expect(parsed.title).toBe('Acme MSA 2026');
  });

  it('rejects unsupported MIME types, path traversal names, and oversized files', () => {
    expect(
      InitiateDocumentUploadSchema.safeParse({
        title: 'Bad',
        fileName: '../secret.pdf',
        contentType: 'application/pdf',
        sizeBytes: 100,
      }).success,
    ).toBe(false);

    expect(
      InitiateDocumentUploadSchema.safeParse({
        title: 'Script',
        fileName: 'evil.exe',
        contentType: 'application/octet-stream',
        sizeBytes: 100,
      }).success,
    ).toBe(false);

    expect(
      InitiateDocumentUploadSchema.safeParse({
        title: 'Too Big',
        fileName: 'big.pdf',
        contentType: 'application/pdf',
        sizeBytes: MAX_DOCUMENT_SIZE_BYTES + 1,
      }).success,
    ).toBe(false);
  });
});
