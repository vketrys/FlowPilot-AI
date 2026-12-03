import { Global, Module } from '@nestjs/common';
import { AiBudgetGuard, createAiProvidersFromEnv } from '@flowpilot/ai';
import { EMBEDDING_PROVIDER, TEXT_GENERATION_PROVIDER } from './ai.types';
import { PrismaAiBudgetStore } from './prisma-ai-budget.store';

@Global()
@Module({
  providers: [
    PrismaAiBudgetStore,
    {
      provide: AiBudgetGuard,
      useFactory: (store: PrismaAiBudgetStore): AiBudgetGuard => new AiBudgetGuard(store),
      inject: [PrismaAiBudgetStore],
    },
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: () => createAiProvidersFromEnv().embeddingProvider,
    },
    {
      provide: TEXT_GENERATION_PROVIDER,
      useFactory: () => createAiProvidersFromEnv().textProvider,
    },
  ],
  exports: [PrismaAiBudgetStore, AiBudgetGuard, EMBEDDING_PROVIDER, TEXT_GENERATION_PROVIDER],
})
export class AiModule {}
