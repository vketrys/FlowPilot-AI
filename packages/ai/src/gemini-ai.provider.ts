import { GoogleGenAI } from '@google/genai';
import {
  EMBEDDING_DIMENSION,
  EmbeddingProvider,
  EmbeddingResult,
  StructuredGenerationParams,
  StructuredGenerationResult,
  TextGenerationProvider,
} from './types.js';

export interface GeminiAiProviderOptions {
  readonly apiKey: string;
  readonly embeddingModel?: string;
  readonly chatModel?: string;
}

export class GeminiAiProvider implements EmbeddingProvider, TextGenerationProvider {
  private readonly ai: GoogleGenAI;
  private readonly embeddingModel: string;
  private readonly chatModel: string;

  constructor(options: GeminiAiProviderOptions) {
    this.ai = new GoogleGenAI({ apiKey: options.apiKey });
    this.embeddingModel = options.embeddingModel || 'text-embedding-004';
    this.chatModel = options.chatModel || 'gemini-2.5-flash';
  }

  public async embedTexts(texts: string[]): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return {
        embeddings: [],
        model: this.embeddingModel,
        usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
      };
    }

    const response = await this.ai.models.embedContent({
      model: this.embeddingModel,
      contents: texts,
      config: {
        outputDimensionality: EMBEDDING_DIMENSION,
      },
    });

    const embeddings = (response.embeddings ?? []).map((item) => item.values ?? []);
    if (
      embeddings.length !== texts.length ||
      embeddings.some((v) => v.length !== EMBEDDING_DIMENSION)
    ) {
      throw new Error('Gemini embedding response dimension mismatch');
    }

    const inputTokens = texts.reduce((sum, t) => sum + Math.max(1, Math.ceil(t.length / 4)), 0);
    return {
      embeddings,
      model: this.embeddingModel,
      usage: {
        inputTokens,
        outputTokens: 0,
        estimatedCostUsd: (inputTokens / 1_000_000) * 0.025,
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
