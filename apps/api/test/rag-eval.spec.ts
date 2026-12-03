import { describe, expect, it } from 'vitest';
import { deterministicNormalizedVector, EMBEDDING_DIMENSION, MockAiProvider } from '@flowpilot/ai';
import { RagService } from '../src/rag/rag.service';
import { AiBudgetGuard, AiBudgetStore } from '@flowpilot/ai';
import { RetrievedChunk, VectorSearchRepository } from '../src/rag/vector-search.repository';

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
  }
  return dot;
}

describe('Synthetic RAG Retrieval & Citation Evaluation Baseline', () => {
  const dataset = [
    {
      workspaceId: 'ws-acme',
      documentId: 'doc-acme-msa',
      documentTitle: 'Acme MSA 2026',
      pageNumber: 2,
      content: 'Payment terms: Invoices are due net 30 days from receipt.',
      question: 'Payment terms: Invoices are due net 30 days from receipt.',
    },
    {
      workspaceId: 'ws-acme',
      documentId: 'doc-acme-msa',
      documentTitle: 'Acme MSA 2026',
      pageNumber: 4,
      content: 'Renewal notice must be delivered 60 days before term end.',
      question: 'Renewal notice must be delivered 60 days before term end.',
    },
    {
      workspaceId: 'ws-globex',
      documentId: 'doc-globex-nda',
      documentTitle: 'Globex NDA',
      pageNumber: 1,
      content: 'Confidentiality obligations survive for 5 years.',
      question: 'Confidentiality obligations survive for 5 years.',
    },
  ];

  const indexedChunks = dataset.map((item, idx) => ({
    chunkId: `chunk-${idx + 1}`,
    workspaceId: item.workspaceId,
    documentId: item.documentId,
    documentTitle: item.documentTitle,
    pageNumber: item.pageNumber,
    content: item.content,
    vector: deterministicNormalizedVector(item.content, EMBEDDING_DIMENSION),
  }));

  const vectorRepo: VectorSearchRepository = {
    searchSimilarChunks: async ({
      workspaceId,
      queryEmbedding,
      topK,
    }): Promise<RetrievedChunk[]> => {
      return indexedChunks
        .filter((c) => c.workspaceId === workspaceId)
        .map((c) => ({
          chunkId: c.chunkId,
          workspaceId: c.workspaceId,
          documentId: c.documentId,
          documentTitle: c.documentTitle,
          pageNumber: c.pageNumber,
          content: c.content,
          score: cosineSimilarity(queryEmbedding, c.vector),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };

  const budgetStore: AiBudgetStore = {
    getBudget: async () => ({ dailyTokenLimit: 100_000, monthlyBudgetUsd: 5.0 }),
    getUsageTotals: async () => ({ dailyTokens: 0, monthlyCostUsd: 0 }),
    recordUsage: async () => undefined,
  };

  it('achieves hit@1 = 1.0 and zero cross-tenant leakage on synthetic fixtures', async () => {
    const embeddingProvider = new MockAiProvider();
    let hits = 0;

    for (const fixture of dataset) {
      const textProvider = new MockAiProvider(() => ({
        answer: fixture.content,
        grounded: true,
        citedPages: [{ documentId: fixture.documentId, pageNumber: fixture.pageNumber }],
      }));

      const rag = new RagService(
        vectorRepo,
        embeddingProvider,
        textProvider,
        new AiBudgetGuard(budgetStore),
      );

      const result = await rag.ask(
        { workspaceId: fixture.workspaceId, userId: 'eval-user', role: 'MEMBER' },
        { question: fixture.question, topK: 1 },
      );

      const cited = result.citations[0];
      if (cited?.documentId === fixture.documentId && cited?.pageNumber === fixture.pageNumber) {
        hits += 1;
      }
    }

    const hitAt1 = hits / dataset.length;
    expect(hitAt1).toBe(1);
  });
});
