import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  AiBudgetExceededError,
  AiBudgetGuard,
  EmbeddingProvider,
  TextGenerationProvider,
  wrapUntrustedDocumentContext,
} from '@flowpilot/ai';
import {
  RagAskInput,
  RagAskResponseDto,
  RagCitationDto,
  TenantContext,
} from '@flowpilot/contracts';
import { z } from 'zod';
import { EMBEDDING_PROVIDER, TEXT_GENERATION_PROVIDER } from '../ai/ai.types';
import {
  RetrievedChunk,
  VECTOR_SEARCH_REPOSITORY,
  VectorSearchRepository,
} from './vector-search.repository';

const RagModelOutputSchema = z.object({
  answer: z.string().min(1),
  grounded: z.boolean().default(true),
  citedPages: z
    .array(
      z.object({
        documentId: z.string(),
        pageNumber: z.number().int().positive(),
      }),
    )
    .default([]),
});

@Injectable()
export class RagService {
  constructor(
    @Inject(VECTOR_SEARCH_REPOSITORY)
    private readonly vectorSearch: VectorSearchRepository,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddingProvider: EmbeddingProvider,
    @Inject(TEXT_GENERATION_PROVIDER)
    private readonly textProvider: TextGenerationProvider,
    @Inject(AiBudgetGuard)
    private readonly budgetGuard: AiBudgetGuard,
  ) {}

  public async ask(tenant: TenantContext, input: RagAskInput): Promise<RagAskResponseDto> {
    try {
      await this.budgetGuard.assertWithinBudget(tenant.workspaceId, 2000);
    } catch (err) {
      if (err instanceof AiBudgetExceededError) {
        throw new HttpException(
          { code: 'AI_BUDGET_EXCEEDED', message: err.message },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw err;
    }

    const embedRes = await this.embeddingProvider.embedTexts([input.question]);
    await this.budgetGuard.recordUsage({
      workspaceId: tenant.workspaceId,
      userId: tenant.userId,
      model: embedRes.model,
      operation: 'rag.embed_query',
      inputTokens: embedRes.usage.inputTokens,
      outputTokens: 0,
      estimatedCostUsd: embedRes.usage.estimatedCostUsd,
    });

    const queryEmbedding = embedRes.embeddings[0] ?? [];
    const rawChunks = await this.vectorSearch.searchSimilarChunks({
      workspaceId: tenant.workspaceId,
      queryEmbedding,
      topK: input.topK,
      documentId: input.documentId,
    });

    // Defense-in-depth tenant filter
    const scopedChunks = rawChunks.filter((c) => c.workspaceId === tenant.workspaceId);

    if (scopedChunks.length === 0) {
      return {
        answer: 'No relevant documents found in this workspace to answer your question.',
        grounded: false,
        citations: [],
        model: embedRes.model,
        usage: {
          inputTokens: embedRes.usage.inputTokens,
          outputTokens: 0,
          estimatedCostUsd: embedRes.usage.estimatedCostUsd,
        },
      };
    }

    const untrustedContext = wrapUntrustedDocumentContext(
      scopedChunks.map((c) => ({
        documentId: c.documentId,
        documentTitle: c.documentTitle,
        pageNumber: c.pageNumber,
        content: c.content,
      })),
    );

    const generation = await this.textProvider.generateStructured({
      systemPrompt:
        'You are FlowPilot AI. Answer strictly from the provided untrusted document excerpts. Return JSON matching { answer, grounded, citedPages: [{ documentId, pageNumber }] }.',
      userPrompt: `${untrustedContext}\n\nUser Question: ${input.question}`,
      schema: RagModelOutputSchema,
      maxOutputTokens: 1024,
    });

    await this.budgetGuard.recordUsage({
      workspaceId: tenant.workspaceId,
      userId: tenant.userId,
      model: generation.model,
      operation: 'rag.ask',
      inputTokens: generation.usage.inputTokens,
      outputTokens: generation.usage.outputTokens,
      estimatedCostUsd: generation.usage.estimatedCostUsd,
    });

    const verifiedCitations = this.verifyCitations(scopedChunks, generation.data.citedPages);

    return {
      answer: generation.data.answer,
      grounded: generation.data.grounded && verifiedCitations.length > 0,
      citations: verifiedCitations,
      model: generation.model,
      usage: {
        inputTokens: embedRes.usage.inputTokens + generation.usage.inputTokens,
        outputTokens: generation.usage.outputTokens,
        estimatedCostUsd: embedRes.usage.estimatedCostUsd + generation.usage.estimatedCostUsd,
      },
    };
  }

  private verifyCitations(
    retrievedChunks: readonly RetrievedChunk[],
    citedPages: readonly { documentId: string; pageNumber: number }[],
  ): RagCitationDto[] {
    const matched: RagCitationDto[] = [];
    const seen = new Set<string>();

    for (const cite of citedPages) {
      const chunk = retrievedChunks.find(
        (c) => c.documentId === cite.documentId && c.pageNumber === cite.pageNumber,
      );
      if (!chunk) {
        continue;
      }
      const key = `${chunk.documentId}:${chunk.pageNumber}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      matched.push({
        documentId: chunk.documentId,
        documentTitle: chunk.documentTitle,
        pageNumber: chunk.pageNumber,
        snippet: chunk.content.slice(0, 200),
        score: chunk.score,
      });
    }

    return matched;
  }
}
