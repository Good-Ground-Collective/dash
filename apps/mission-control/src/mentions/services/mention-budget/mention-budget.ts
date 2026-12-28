import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import type { MentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import type { MentionSettings } from '#src/platform/definitions/config/mention-environment.ts';

const spendMentionBudgetPropsSchema = z.object({
  spend: z.custom<Pick<MentionSpendRepository, 'spentAcrossWorkspaces'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<MentionSettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the mention classifier's monthly budget stands. */
export type MentionBudgetStanding = MonthlySpendBudgetStanding;

export interface MentionBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<MentionBudgetStanding>;
}

/** Meters the mention classifier's budget from recorded spend. */
export class SpendMentionBudget implements MentionBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendMentionBudgetPropsSchema>) {
    const parsed = spendMentionBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      ownerTimeZone: parsed.ownerTimeZone,
      monthlyBudgetUsd: parsed.settings.monthlyBudgetUsd,
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: { now: Date }): Promise<MentionBudgetStanding> {
    return this.budget.standing(props);
  }
}
