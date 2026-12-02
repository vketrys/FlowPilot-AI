import { Global, Module } from '@nestjs/common';
import { WorkspaceContextGuard } from './workspace-context.guard';

@Global()
@Module({
  providers: [WorkspaceContextGuard],
  exports: [WorkspaceContextGuard],
})
export class TenancyModule {}
