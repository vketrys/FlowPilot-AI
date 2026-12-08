export * from './types';
export * from './mock-ai.provider';
export * from './gemini-ai.provider';
export * from './budget';
export * from './prompt-safety';

import { GeminiAiProvider } from './gemini-ai.provider';
import { MockAiProvider } from './mock-ai.provider';
import { EmbeddingProvider, TextGenerationProvider } from './types';

export function createAiProvidersFromEnv(): {
  embeddingProvider: EmbeddingProvider;
  textProvider: TextGenerationProvider;
  isMock: boolean;
} {
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && process.env.NODE_ENV !== 'test') {
    const gemini = new GeminiAiProvider({ apiKey });
    return {
      embeddingProvider: gemini,
      textProvider: gemini,
      isMock: false,
    };
  }

  const mock = new MockAiProvider();
  return {
    embeddingProvider: mock,
    textProvider: mock,
    isMock: true,
  };
}
