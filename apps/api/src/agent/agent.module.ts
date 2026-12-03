import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module';
import { TasksModule } from '../tasks/tasks.module';
import { AgentOrchestratorService } from './agent-orchestrator.service';
import { AgentToolsRegistry } from './agent-tools.registry';
import { AgentController } from './agent.controller';
import { ApprovalsService } from './approvals.service';

@Module({
  imports: [RagModule, TasksModule],
  controllers: [AgentController],
  providers: [AgentToolsRegistry, AgentOrchestratorService, ApprovalsService],
  exports: [AgentOrchestratorService, ApprovalsService],
})
export class AgentModule {}
