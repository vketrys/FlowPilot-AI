import { Module } from '@nestjs/common';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { DocumentsModule } from './documents/documents.module';
import { HealthModule } from './health/health.module';
import { RagModule } from './rag/rag.module';
import { StorageModule } from './storage/storage.module';
import { TasksModule } from './tasks/tasks.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

@Module({
  imports: [
    DatabaseModule,
    AiModule,
    StorageModule,
    AuthModule,
    TenancyModule,
    WorkspacesModule,
    TasksModule,
    DocumentsModule,
    RagModule,
    HealthModule,
  ],
})
export class AppModule {}
