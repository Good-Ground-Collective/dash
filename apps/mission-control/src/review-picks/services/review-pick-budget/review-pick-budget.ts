import { z } from 'zod';

import type { ReviewPickSettings } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';

const microUsdPerUsd = 1_000_000;

const spendReviewPickBudgetPropsSchema = z.object({
  spend: z.custom<Pick<ReviewPickSpendRepository, 'spentSince'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<ReviewPickSettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the monthly budget for picking lines stands. */
export interface ReviewPickBudgetStanding {
  /** `YYYY-MM`, in the owner's time zone. */
  month: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** Whether what is left of the cap no longer covers one more call at its worst case. */
  reached: boolean;
  /** When the next budget month starts and picking can resume. */
  resetsAt: Date;
}

export interface ReviewPickBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<ReviewPickBudgetStanding>;
}

/** Meters the budget from recorded spend, with the month starting at local midnight on the 1st in the owner's time zone, as the briefing's does. */
export class SpendReviewPickBudget implements ReviewPickBudget {
  private readonly spend: Pick<ReviewPickSpendRepository, 'spentSince'>;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly capMicroUsd: number;
  private readonly worstCaseMicroUsd: number;

  constructor(props: z.input<typeof spendReviewPickBudgetPropsSchema>) {
    const parsed = spendReviewPickBudgetPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.ownerTimeZone = parsed.ownerTimeZone;
    this.capMicroUsd = Math.round(
      parsed.settings.monthlyBudgetUsd * microUsdPerUsd,
    );
    this.worstCaseMicroUsd = parsed.worstCaseMicroUsd;
  }

  async standing(props: { now: Date }): Promise<ReviewPickBudgetStanding> {
    const month = BudgetMonth.of({
      now: props.now,
      timeZone: await this.ownerTimeZone.zone(),
    });
    const spentMicroUsd = await this.spend.spentSince({
      since: month.startsAt,
    });

    return {
      month: month.label,
      spentMicroUsd,
      capMicroUsd: this.capMicroUsd,
      reached: spentMicroUsd + this.worstCaseMicroUsd > this.capMicroUsd,
      resetsAt: month.endsAt,
    };
  }
}
