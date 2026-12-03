import { Module } from '@nestjs/common';
import { RagController } from './rag.controller';
import { RagService } from './rag.service';
import { PgVectorSearchRepository, VECTOR_SEARCH_REPOSITORY } from './vector-search.repository';

@Module({
  controllers: [RagController],
  providers: [
    PgVectorSearchRepository,
    {
      provide: VECTOR_SEARCH_REPOSITORY,
      useExisting: PgVectorSearchRepository,
    },
    RagService,
  ],
  exports: [RagService, VECTOR_SEARCH_REPOSITORY],
})
export class RagModule {}
