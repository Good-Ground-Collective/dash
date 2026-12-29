import { z } from 'zod';

import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';

interface SpentSince {
  spentSince(props: { since: Date; workspaceId: string }): Promise<number>;
}

/** Where a feature's cap is read, so a change to it holds from the next call. */
export interface MonthlySpendCap {
  /** The cap that applies to the workspace now, in millionths of a US dollar. */
  capMicroUsd(props: { workspaceId: string }): Promise<number>;
}

const monthlySpendBudgetPropsSchema = z.object({
  spend: z.custom<SpentSince>(),
  timeZones: z.custom<WorkspaceTimeZoneReader>(),
  cap: z.custom<MonthlySpendCap>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one metered call can cost.'),
});

/** Where a feature's monthly budget stands in one workspace. */
export interface MonthlySpendBudgetStanding {
  /** `YYYY-MM`, in the workspace's time zone. */
  month: string;
  spentMicroUsd: number;
  capMicroUsd: number;
  /** Whether what is left of the cap no longer covers one more call at its worst case. */
  reached: boolean;
  /** When the next budget month starts and the budget resets. */
  resetsAt: Date;
}

/**
 * Meters each workspace's budget from the spend recorded in it, against the cap that applies to
 * it now, with the month starting at local midnight on the 1st in the workspace's time zone.
 */
export class MonthlySpendBudget {
  private readonly spend: SpentSince;
  private readonly timeZones: WorkspaceTimeZoneReader;
  private readonly cap: MonthlySpendCap;
  private readonly worstCaseMicroUsd: number;

  constructor(props: z.input<typeof monthlySpendBudgetPropsSchema>) {
    const parsed = monthlySpendBudgetPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.timeZones = parsed.timeZones;
    this.cap = parsed.cap;
    this.worstCaseMicroUsd = parsed.worstCaseMicroUsd;
  }

  /** The workspace's standing in the budget month that contains `now`. */
  async standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<MonthlySpendBudgetStanding> {
    const { now, workspaceId } = props;
    const month = BudgetMonth.of({
      now,
      timeZone: await this.timeZones.zone({ workspaceId }),
    });
    const spentMicroUsd = await this.spend.spentSince({
      since: month.startsAt,
      workspaceId,
    });
    const capMicroUsd = await this.cap.capMicroUsd({ workspaceId });

    return {
      month: month.label,
      spentMicroUsd,
      capMicroUsd,
      reached: spentMicroUsd + this.worstCaseMicroUsd > capMicroUsd,
      resetsAt: month.endsAt,
    };
  }
}
