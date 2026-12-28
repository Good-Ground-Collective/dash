import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import type { SummarySettings } from '#src/platform/definitions/config/summary-environment.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';

const spendSummaryBudgetPropsSchema = z.object({
  spend: z.custom<Pick<SummarySpendRepository, 'spentAcrossWorkspaces'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<SummarySettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one summary can cost.'),
});

/** Where the summaries' monthly budget stands. */
export type SummaryBudgetStanding = MonthlySpendBudgetStanding;

export interface SummaryBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<SummaryBudgetStanding>;
}

/** Meters the summaries' budget from recorded summary spend. */
export class SpendSummaryBudget implements SummaryBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendSummaryBudgetPropsSchema>) {
    const parsed = spendSummaryBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      ownerTimeZone: parsed.ownerTimeZone,
      monthlyBudgetUsd: parsed.settings.monthlyBudgetUsd,
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: { now: Date }): Promise<SummaryBudgetStanding> {
    return this.budget.standing(props);
  }
}
