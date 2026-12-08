import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { EMBEDDING_DIMENSION } from '@flowpilot/ai';
import { PrismaService } from '../database/prisma.service';

export const VECTOR_SEARCH_REPOSITORY = Symbol('VECTOR_SEARCH_REPOSITORY');

export interface RetrievedChunk {
  readonly chunkId: string;
  readonly workspaceId: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly pageNumber: number;
  readonly content: string;
  readonly score: number;
}

export interface SearchSimilarChunksParams {
  readonly workspaceId: string;
  readonly queryEmbedding: number[];
  readonly topK: number;
  readonly documentId?: string;
}

export interface VectorSearchRepository {
  searchSimilarChunks(params: SearchSimilarChunksParams): Promise<RetrievedChunk[]>;
}

interface RawSearchRow {
  chunkId: string;
  workspaceId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  content: string;
  score: number;
}

@Injectable()
export class PgVectorSearchRepository implements VectorSearchRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  public async searchSimilarChunks(params: SearchSimilarChunksParams): Promise<RetrievedChunk[]> {
    if (
      params.queryEmbedding.length !== EMBEDDING_DIMENSION ||
      params.queryEmbedding.some((n) => !Number.isFinite(n))
    ) {
      throw new BadRequestException(
        `Invalid query embedding: expected ${EMBEDDING_DIMENSION} finite numbers`,
      );
    }

    const vectorLiteral = `[${params.queryEmbedding.map((n) => Number(n)).join(',')}]`;
    const limit = Math.min(Math.max(params.topK, 1), 10);

    const rows = params.documentId
      ? await this.prisma.$queryRaw<RawSearchRow[]>`
          SELECT
            dc.id AS "chunkId",
            dc.workspace_id AS "workspaceId",
            d.id AS "documentId",
            d.title AS "documentTitle",
            dc.page_number AS "pageNumber",
            dc.content AS "content",
            (1 - (dc.embedding <=> ${vectorLiteral}::vector))::float AS "score"
          FROM document_chunks dc
          INNER JOIN document_versions dv ON dv.id = dc.document_version_id
          INNER JOIN documents d ON d.id = dv.document_id
          WHERE dc.workspace_id = ${params.workspaceId}
            AND dv.workspace_id = ${params.workspaceId}
            AND d.workspace_id = ${params.workspaceId}
            AND dv.status = 'READY'
            AND dv.version_number = (
              SELECT MAX(dv2.version_number)
              FROM document_versions dv2
              WHERE dv2.document_id = dv.document_id
                AND dv2.workspace_id = dv.workspace_id
                AND dv2.status = 'READY'
            )
            AND dc.embedding IS NOT NULL
            AND d.id = ${params.documentId}
          ORDER BY dc.embedding <=> ${vectorLiteral}::vector ASC
          LIMIT ${limit}
        `
      : await this.prisma.$queryRaw<RawSearchRow[]>`
          SELECT
            dc.id AS "chunkId",
            dc.workspace_id AS "workspaceId",
            d.id AS "documentId",
            d.title AS "documentTitle",
            dc.page_number AS "pageNumber",
            dc.content AS "content",
            (1 - (dc.embedding <=> ${vectorLiteral}::vector))::float AS "score"
          FROM document_chunks dc
          INNER JOIN document_versions dv ON dv.id = dc.document_version_id
          INNER JOIN documents d ON d.id = dv.document_id
          WHERE dc.workspace_id = ${params.workspaceId}
            AND dv.workspace_id = ${params.workspaceId}
            AND d.workspace_id = ${params.workspaceId}
            AND dv.status = 'READY'
            AND dv.version_number = (
              SELECT MAX(dv2.version_number)
              FROM document_versions dv2
              WHERE dv2.document_id = dv.document_id
                AND dv2.workspace_id = dv.workspace_id
                AND dv2.status = 'READY'
            )
            AND dc.embedding IS NOT NULL
          ORDER BY dc.embedding <=> ${vectorLiteral}::vector ASC
          LIMIT ${limit}
        `;

    return rows;
  }
}
