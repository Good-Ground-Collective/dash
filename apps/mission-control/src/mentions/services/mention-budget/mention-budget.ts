import { z } from 'zod';

import {
  MonthlySpendBudget,
  type MonthlySpendBudgetStanding,
} from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';
import type { MentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';

const spendMentionBudgetPropsSchema = z.object({
  spend: z.custom<Pick<MentionSpendRepository, 'spentSince'>>(),
  timeZones: z.custom<WorkspaceTimeZoneReader>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  worstCaseMicroUsd: z
    .int()
    .nonnegative()
    .describe('The most one call can cost.'),
});

/** Where the mention classifier's monthly budget stands. */
export type MentionBudgetStanding = MonthlySpendBudgetStanding;

export interface MentionBudget {
  /** The workspace's standing in the budget month that contains `now`. */
  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<MentionBudgetStanding>;
}

/** Meters the mention classifier's budget from recorded spend. */
export class SpendMentionBudget implements MentionBudget {
  private readonly budget: MonthlySpendBudget;

  constructor(props: z.input<typeof spendMentionBudgetPropsSchema>) {
    const parsed = spendMentionBudgetPropsSchema.parse(props);
    this.budget = new MonthlySpendBudget({
      spend: parsed.spend,
      timeZones: parsed.timeZones,
      cap: {
        capMicroUsd: async (props) => {
          const { effective } = await parsed.workspaceSettings.effective(props);
          return effective.mentionMonthlyBudgetMicroUsd;
        },
      },
      worstCaseMicroUsd: parsed.worstCaseMicroUsd,
    });
  }

  standing(props: {
    now: Date;
    workspaceId: string;
  }): Promise<MentionBudgetStanding> {
    return this.budget.standing(props);
  }
}
