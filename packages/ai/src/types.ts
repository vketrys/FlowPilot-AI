export const EMBEDDING_DIMENSION = 768;

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly estimatedCostUsd: number;
}

export interface EmbeddingResult {
  readonly embeddings: number[][];
  readonly model: string;
  readonly usage: TokenUsage;
}

export interface EmbeddingProvider {
  embedTexts(texts: string[]): Promise<EmbeddingResult>;
}

export interface StructuredSchema<T> {
  parse(input: unknown): T;
}

export interface StructuredGenerationParams<T> {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly schema: StructuredSchema<T>;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
}

export interface StructuredGenerationResult<T> {
  readonly data: T;
  readonly model: string;
  readonly usage: TokenUsage;
}

export interface TextGenerationProvider {
  generateStructured<T>(
    params: StructuredGenerationParams<T>,
  ): Promise<StructuredGenerationResult<T>>;
}
