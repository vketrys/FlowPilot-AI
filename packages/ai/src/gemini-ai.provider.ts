import { GoogleGenAI } from '@google/genai';
import {
  EMBEDDING_DIMENSION,
  EmbeddingProvider,
  EmbeddingResult,
  StructuredGenerationParams,
  StructuredGenerationResult,
  TextGenerationProvider,
} from './types';

export interface GeminiAiProviderOptions {
  readonly apiKey: string;
  readonly embeddingModel?: string;
  readonly chatModel?: string;
}

const MAX_EMBED_BATCH_SIZE = 100;

export class GeminiAiProvider implements EmbeddingProvider, TextGenerationProvider {
  private readonly ai: GoogleGenAI;
  private readonly embeddingModel: string;
  private readonly chatModel: string;

  constructor(options: GeminiAiProviderOptions) {
    this.ai = new GoogleGenAI({ apiKey: options.apiKey });
    this.embeddingModel =
      options.embeddingModel || process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
    this.chatModel = options.chatModel || process.env.GEMINI_CHAT_MODEL || 'gemini-3-flash-preview';
  }

  public async embedTexts(texts: string[]): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return {
        embeddings: [],
        model: this.embeddingModel,
        usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
      };
    }

    const allEmbeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += MAX_EMBED_BATCH_SIZE) {
      const batch = texts.slice(i, i + MAX_EMBED_BATCH_SIZE);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);

      try {
        const response = await this.ai.models.embedContent({
          model: this.embeddingModel,
          contents: batch,
          config: {
            outputDimensionality: EMBEDDING_DIMENSION,
            abortSignal: controller.signal,
          },
        });

        const batchVectors = (response.embeddings ?? []).map((item) => item.values ?? []);
        if (
          batchVectors.length !== batch.length ||
          batchVectors.some((v) => v.length !== EMBEDDING_DIMENSION)
        ) {
          throw new Error('Gemini embedding response dimension mismatch');
        }
        allEmbeddings.push(...batchVectors);
      } finally {
        clearTimeout(timer);
      }
    }

    const inputTokens = texts.reduce((sum, t) => sum + Math.max(1, Math.ceil(t.length / 4)), 0);
    return {
      embeddings: allEmbeddings,
      model: this.embeddingModel,
      usage: {
        inputTokens,
        outputTokens: 0,
        estimatedCostUsd: (inputTokens / 1_000_000) * 0.15,
      },
    };
  }

  public async generateStructured<T>(
    params: StructuredGenerationParams<T>,
  ): Promise<StructuredGenerationResult<T>> {
    const timeoutMs = params.timeoutMs ?? 20_000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.ai.models.generateContent({
        model: this.chatModel,
        contents: params.userPrompt,
        config: {
          systemInstruction: params.systemPrompt,
          responseMimeType: 'application/json',
          maxOutputTokens: params.maxOutputTokens ?? 1024,
          abortSignal: controller.signal,
        },
      });

      const rawText = response.text ?? '';
      const parsedJson = JSON.parse(rawText) as unknown;
      const data = params.schema.parse(parsedJson);

      const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
      const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;
      const estimatedCostUsd = (inputTokens / 1_000_000) * 0.15 + (outputTokens / 1_000_000) * 0.6;

      return {
        data,
        model: this.chatModel,
        usage: {
          inputTokens,
          outputTokens,
          estimatedCostUsd,
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
