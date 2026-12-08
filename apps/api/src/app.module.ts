import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AgentModule } from './agent/agent.module';
import { AiModule } from './ai/ai.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { DocumentsModule } from './documents/documents.module';
import { HealthModule } from './health/health.module';
import { TraceLoggingInterceptor } from './observability/trace-logging.interceptor';
import { RagModule } from './rag/rag.module';
import { StorageModule } from './storage/storage.module';
import { TasksModule } from './tasks/tasks.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

@Module({
  imports: [
    DatabaseModule,
    AiModule,
    AuditModule,
    StorageModule,
    AuthModule,
    TenancyModule,
    WorkspacesModule,
    TasksModule,
    DocumentsModule,
    RagModule,
    AgentModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: TraceLoggingInterceptor,
    },
  ],
})
export class AppModule {}
