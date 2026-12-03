import * as crypto from 'crypto';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ParsedChunk {
  readonly pageNumber: number;
  readonly chunkIndex: number;
  readonly content: string;
  readonly contentHash: string;
}

export class PermanentFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentFormatError';
  }
}

const DEFAULT_MAX_CHUNK_CHARS = 1000;

export function chunkPageText(
  pageNumber: number,
  text: string,
  maxChars = DEFAULT_MAX_CHUNK_CHARS,
): ParsedChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const chunks: ParsedChunk[] = [];
  let offset = 0;
  let chunkIndex = 0;

  while (offset < normalized.length) {
    const slice = normalized.slice(offset, offset + maxChars).trim();
    if (slice.length > 0) {
      const contentHash = crypto.createHash('sha256').update(slice).digest('hex');
      chunks.push({
        pageNumber,
        chunkIndex,
        content: slice,
        contentHash,
      });
      chunkIndex += 1;
    }
    offset += maxChars;
  }

  return chunks;
}

export async function parseDocumentToChunks(
  bytes: Buffer,
  contentType: string,
): Promise<ParsedChunk[]> {
  if (bytes.length === 0) {
    throw new PermanentFormatError('Document file is empty');
  }

  if (contentType === 'text/plain') {
    const text = bytes.toString('utf8');
    const pages = text.split(/\f/);
    const allChunks: ParsedChunk[] = [];
    pages.forEach((pageText, idx) => {
      allChunks.push(...chunkPageText(idx + 1, pageText));
    });
    if (allChunks.length === 0) {
      throw new PermanentFormatError('Text document contains no readable content');
    }
    return allChunks;
  }

  if (contentType === 'application/pdf') {
    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(bytes),
        useSystemFonts: true,
        verbosity: 0,
      });
      const pdf = await loadingTask.promise;
      const allChunks: ParsedChunk[] = [];

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map((item) => ('str' in item ? item.str : '')).join(' ');
        allChunks.push(...chunkPageText(pageNum, pageText));
      }

      if (allChunks.length === 0) {
        throw new PermanentFormatError('PDF document contains no extractable text');
      }
      return allChunks;
    } catch (err) {
      if (err instanceof PermanentFormatError) {
        throw err;
      }
      throw new PermanentFormatError(
        err instanceof Error ? `Invalid PDF format: ${err.message}` : 'Invalid PDF format',
      );
    }
  }

  throw new PermanentFormatError(`Unsupported contentType: ${contentType}`);
}
