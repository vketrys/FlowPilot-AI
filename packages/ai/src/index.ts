export * from './types.js';
export * from './mock-ai.provider.js';
export * from './gemini-ai.provider.js';
export * from './budget.js';
export * from './prompt-safety.js';

import { GeminiAiProvider } from './gemini-ai.provider.js';
import { MockAiProvider } from './mock-ai.provider.js';
import { EmbeddingProvider, TextGenerationProvider } from './types.js';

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
