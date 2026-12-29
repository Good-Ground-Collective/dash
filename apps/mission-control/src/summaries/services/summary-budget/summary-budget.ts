import { z } from 'zod';

import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';

const spendSummaryBudgetPropsSchema = z.object({
  spend: z.custom<Pick<SummarySpendRepository, 'spentSince'>>(),
  timeZones: z.custom<WorkspaceTimeZoneReader>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one summary can cost.'),
});

/** Where the summaries' monthly budget stands. */
export type SummaryBudgetStanding = MonthlySpendBudgetStanding;

export interface SummaryBudget {
  /** The workspace's standing in the budget month that contains `now`. */
  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<SummaryBudgetStanding>;
}

/** Meters the summaries' budget from recorded summary spend. */
export class SpendSummaryBudget implements SummaryBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendSummaryBudgetPropsSchema>) {
    const parsed = spendSummaryBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      timeZones: parsed.timeZones,
      cap: {
        capMicroUsd: async (props) => {
          const { effective } = await parsed.workspaceSettings.effective(props);
          return effective.summaryMonthlyBudgetMicroUsd;
        },
      },
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<SummaryBudgetStanding> {
    return this.budget.standing(props);
  }
}
