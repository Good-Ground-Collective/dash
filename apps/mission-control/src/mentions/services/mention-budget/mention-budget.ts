import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/briefing/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/briefing/services/budget-month/budget-month.ts';
import type { MentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import type { MentionSettings } from '#src/platform/definitions/config/mention-environment.ts';

const microUsdPerUsd = 1_000_000;

const spendMentionBudgetPropsSchema = z.object({
  spend: z.custom<Pick<MentionSpendRepository, 'spentSince'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  settings: z.custom<Pick<MentionSettings, 'monthlyBudgetUsd'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the mention classifier's monthly budget stands. */
export interface MentionBudgetStanding {
  /** `YYYY-MM`, in the owner's time zone. */
  month: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** Whether what is left of the cap no longer covers one more call at its worst case. */
  reached: boolean;
}

export interface MentionBudget {
  /** The standing in the budget month that contains `now`. */
  standing(props: { now: Date }): Promise<MentionBudgetStanding>;
}

/** Meters the budget from recorded spend, with the month starting at local midnight on the 1st in the owner's time zone, as the briefing's does. */
export class SpendMentionBudget implements MentionBudget {
  private readonly spend: Pick<MentionSpendRepository, 'spentSince'>;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly capMicroUsd: number;
  private readonly worstCaseMicroUsd: number;

  constructor(props: z.input<typeof spendMentionBudgetPropsSchema>) {
    const parsed = spendMentionBudgetPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.ownerTimeZone = parsed.ownerTimeZone;
    this.capMicroUsd = Math.round(
      parsed.settings.monthlyBudgetUsd * microUsdPerUsd,
    );
    this.worstCaseMicroUsd = parsed.worstCaseMicroUsd;
  }

  async standing(props: { now: Date }): Promise<MentionBudgetStanding> {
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
