import { Inject, Injectable } from '@nestjs/common';
import {
  AiBudgetStore,
  AiUsageEntry,
  WorkspaceBudgetConfig,
  WorkspaceUsageTotals,
} from '@flowpilot/ai';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class PrismaAiBudgetStore implements AiBudgetStore {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  public async getBudget(workspaceId: string): Promise<WorkspaceBudgetConfig | null> {
    const budget = await this.prisma.workspaceAiBudget.findUnique({
      where: { workspaceId },
    });

    if (!budget) {
      return null;
    }

    return {
      dailyTokenLimit: budget.dailyTokenLimit,
      monthlyBudgetUsd: budget.monthlyBudgetUsd,
    };
  }

  public async getUsageTotals(
    workspaceId: string,
    dayStart: Date,
    monthStart: Date,
  ): Promise<WorkspaceUsageTotals> {
    const [dailyLogs, monthlyLogs] = await Promise.all([
      this.prisma.aiUsageLog.findMany({
        where: {
          workspaceId,
          createdAt: { gte: dayStart },
        },
        select: { inputTokens: true, outputTokens: true },
      }),
      this.prisma.aiUsageLog.findMany({
        where: {
          workspaceId,
          createdAt: { gte: monthStart },
        },
        select: { estimatedCostUsd: true },
      }),
    ]);

    const dailyTokens = dailyLogs.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
    const monthlyCostUsd = monthlyLogs.reduce((sum, row) => sum + row.estimatedCostUsd, 0);

    return { dailyTokens, monthlyCostUsd };
  }

  public async recordUsage(entry: AiUsageEntry): Promise<void> {
    await this.prisma.aiUsageLog.create({
      data: {
        workspaceId: entry.workspaceId,
        userId: entry.userId ?? null,
        model: entry.model,
        operation: entry.operation,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        estimatedCostUsd: entry.estimatedCostUsd,
      },
    });
  }
}
