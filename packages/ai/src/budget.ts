export const DEFAULT_DAILY_TOKEN_LIMIT = 100_000;
export const DEFAULT_MONTHLY_BUDGET_USD = 5.0;

export class AiBudgetExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiBudgetExceededError';
  }
}

export interface WorkspaceBudgetConfig {
  readonly dailyTokenLimit: number;
  readonly monthlyBudgetUsd: number;
}

export interface WorkspaceUsageTotals {
  readonly dailyTokens: number;
  readonly monthlyCostUsd: number;
}

export interface AiUsageEntry {
  readonly workspaceId: string;
  readonly userId?: string | null;
  readonly model: string;
  readonly operation: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly estimatedCostUsd: number;
}

export interface AiBudgetStore {
  getBudget(workspaceId: string): Promise<WorkspaceBudgetConfig | null>;
  getUsageTotals(
    workspaceId: string,
    dayStart: Date,
    monthStart: Date,
  ): Promise<WorkspaceUsageTotals>;
  recordUsage(entry: AiUsageEntry): Promise<void>;
}

export class AiBudgetGuard {
  constructor(private readonly store: AiBudgetStore) {}

  public async assertWithinBudget(
    workspaceId: string,
    estimatedAdditionalTokens: number,
  ): Promise<void> {
    const budget = (await this.store.getBudget(workspaceId)) ?? {
      dailyTokenLimit: DEFAULT_DAILY_TOKEN_LIMIT,
      monthlyBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    };

    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const totals = await this.store.getUsageTotals(workspaceId, dayStart, monthStart);

    if (totals.dailyTokens + estimatedAdditionalTokens > budget.dailyTokenLimit) {
      throw new AiBudgetExceededError(
        `Workspace daily AI token limit (${budget.dailyTokenLimit}) exceeded`,
      );
    }

    if (totals.monthlyCostUsd >= budget.monthlyBudgetUsd) {
      throw new AiBudgetExceededError(
        `Workspace monthly AI budget ($${budget.monthlyBudgetUsd.toFixed(2)}) exceeded`,
      );
    }
  }

  public async recordUsage(entry: AiUsageEntry): Promise<void> {
    await this.store.recordUsage(entry);
  }
}
