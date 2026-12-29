import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';

const microUsdPerUsd = 1_000_000;

interface SpentAcrossWorkspaces {
  spentAcrossWorkspaces(props: { since: Date }): Promise<number>;
}

const monthlySpendBudgetPropsSchema = z.object({
  spend: z.custom<SpentAcrossWorkspaces>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  monthlyBudgetUsd: z.number().nonnegative(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one metered call can cost.'),
});

/** Where a feature's monthly budget stands. */
export interface MonthlySpendBudgetStanding {
  /** `YYYY-MM`, in the owner's time zone. */
  month: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** Whether what is left of the cap no longer covers one more call at its worst case. */
  reached: boolean;
  /** When the next budget month starts and the budget resets. */
  resetsAt: Date;
}

/**
 * Meters a budget from the spend recorded in every workspace, with the month starting at local
 * midnight on the 1st in the owner's time zone, as the briefing's does.
 */
export class MonthlySpendBudget {
  private readonly spend: SpentAcrossWorkspaces;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private readonly capMicroUsd: number;
  private readonly worstCaseMicroUsd: number;

  constructor(props: z.input<typeof monthlySpendBudgetPropsSchema>) {
    const parsed = monthlySpendBudgetPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.ownerTimeZone = parsed.ownerTimeZone;
    this.capMicroUsd = Math.round(parsed.monthlyBudgetUsd * microUsdPerUsd);
    this.worstCaseMicroUsd = parsed.worstCaseMicroUsd;
  }

  /** The standing in the budget month that contains `now`. */
  async standing(props: { now: Date }): Promise<MonthlySpendBudgetStanding> {
    const month = BudgetMonth.of({
      now: props.now,
      timeZone: await this.ownerTimeZone.zone(),
    });
    const spentMicroUsd = await this.spend.spentAcrossWorkspaces({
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
