import { z } from 'zod';

import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const spendReviewPickBudgetPropsSchema = z.object({
  spend: z.custom<Pick<ReviewPickSpendRepository, 'spentSince'>>(),
  timeZones: z.custom<WorkspaceTimeZoneReader>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the monthly budget for picking lines stands; `resetsAt` is when picking can resume. */
export type ReviewPickBudgetStanding = MonthlySpendBudgetStanding;

export interface ReviewPickBudget {
  /** The workspace's standing in the budget month that contains `now`. */
  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<ReviewPickBudgetStanding>;
}

/** Meters the budget for picking lines from recorded spend. */
export class SpendReviewPickBudget implements ReviewPickBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendReviewPickBudgetPropsSchema>) {
    const parsed = spendReviewPickBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      timeZones: parsed.timeZones,
      cap: {
        capMicroUsd: async (props) => {
          const { effective } = await parsed.workspaceSettings.effective(props);
          return effective.reviewPickMonthlyBudgetMicroUsd;
        },
      },
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<ReviewPickBudgetStanding> {
    return this.budget.standing(props);
  }
}
