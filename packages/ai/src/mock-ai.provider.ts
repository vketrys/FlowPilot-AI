import * as crypto from 'crypto';
import {
  EMBEDDING_DIMENSION,
  EmbeddingProvider,
  EmbeddingResult,
  StructuredGenerationParams,
  StructuredGenerationResult,
  TextGenerationProvider,
} from './types.js';

export type MockResponder = (prompt: string) => unknown;

export class MockAiProvider implements EmbeddingProvider, TextGenerationProvider {
  constructor(private readonly responder?: MockResponder) {}

  public async embedTexts(texts: string[]): Promise<EmbeddingResult> {
    const embeddings = texts.map((text) =>
      deterministicNormalizedVector(text, EMBEDDING_DIMENSION),
    );
    const inputTokens = texts.reduce((sum, t) => sum + Math.max(1, Math.ceil(t.length / 4)), 0);

    return {
      embeddings,
      model: 'mock-embedding-768',
      usage: {
        inputTokens,
        outputTokens: 0,
        estimatedCostUsd: 0,
      },
    };
  }

  public async generateStructured<T>(
    params: StructuredGenerationParams<T>,
  ): Promise<StructuredGenerationResult<T>> {
    const raw = this.responder ? this.responder(params.userPrompt) : {};
    const data = params.schema.parse(raw);
    const inputTokens = Math.max(
      1,
      Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 4),
    );
    const outputTokens = Math.max(1, Math.ceil(JSON.stringify(data).length / 4));

    return {
      data,
      model: 'mock-gemini-structured',
      usage: {
        inputTokens,
        outputTokens,
        estimatedCostUsd: 0,
      },
    };
  }
}

export function deterministicNormalizedVector(text: string, dimension: number): number[] {
  const vector = new Array<number>(dimension);
  let seed = crypto.createHash('sha256').update(text).digest();

  for (let i = 0; i < dimension; i += 1) {
    if (i > 0 && i % 32 === 0) {
      seed = crypto.createHash('sha256').update(seed).digest();
    }
    const byte = seed[i % 32];
    vector[i] = byte / 127.5 - 1.0;
  }

  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}
