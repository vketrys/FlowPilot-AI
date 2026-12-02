import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { TasksModule } from './tasks/tasks.module';
import { TenancyModule } from './tenancy/tenancy.module';
import { WorkspacesModule } from './workspaces/workspaces.module';

@Module({
  imports: [DatabaseModule, AuthModule, TenancyModule, WorkspacesModule, TasksModule, HealthModule],
})
export class AppModule {}
