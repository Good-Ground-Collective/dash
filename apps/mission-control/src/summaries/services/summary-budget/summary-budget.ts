import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/briefing/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/briefing/services/budget-month/budget-month.ts';
import type { SummarySettings } from '#src/platform/definitions/config/summary-environment.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';

const microUsdPerUsd = 1_000_000;

const spendSummaryBudgetPropsSchema = z.object({
  spend: z.custom<Pick<SummarySpendRepository, 'spentSince'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<SummarySettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one summary can cost.'),
});

/** Where the summaries' monthly budget stands. */
export interface SummaryBudgetStanding {
  /** `YYYY-MM`, in the owner's time zone. */
  month: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** Whether what is left of the cap no longer covers one more summary at its worst case. */
  reached: boolean;
}

export interface SummaryBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<SummaryBudgetStanding>;
}

/** Meters the budget from recorded summary spend, with the month starting at local midnight on the 1st in the owner's time zone, as the briefing's does. */
export class SpendSummaryBudget implements SummaryBudget {
  private readonly spend: Pick<SummarySpendRepository, 'spentSince'>;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly capMicroUsd: number;
  private readonly worstCaseMicroUsd: number;

  constructor(props: z.input<typeof spendSummaryBudgetPropsSchema>) {
    const parsed = spendSummaryBudgetPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.ownerTimeZone = parsed.ownerTimeZone;
    this.capMicroUsd = Math.round(
      parsed.settings.monthlyBudgetUsd * microUsdPerUsd,
    );
    this.worstCaseMicroUsd = parsed.worstCaseMicroUsd;
  }

  async standing(props: { now: Date }): Promise<SummaryBudgetStanding> {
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
    };
  }
}
