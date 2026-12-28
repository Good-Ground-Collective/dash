import { z } from 'zod';

import type { ReviewPickSettings } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';

const spendReviewPickBudgetPropsSchema = z.object({
  spend: z.custom<Pick<ReviewPickSpendRepository, 'spentAcrossWorkspaces'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<ReviewPickSettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the monthly budget for picking lines stands; `resetsAt` is when picking can resume. */
export type ReviewPickBudgetStanding = MonthlySpendBudgetStanding;

export interface ReviewPickBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<ReviewPickBudgetStanding>;
}

/** Meters the budget for picking lines from recorded spend. */
export class SpendReviewPickBudget implements ReviewPickBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendReviewPickBudgetPropsSchema>) {
    const parsed = spendReviewPickBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      ownerTimeZone: parsed.ownerTimeZone,
      monthlyBudgetUsd: parsed.settings.monthlyBudgetUsd,
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: { now: Date }): Promise<ReviewPickBudgetStanding> {
    return this.budget.standing(props);
  }
}
