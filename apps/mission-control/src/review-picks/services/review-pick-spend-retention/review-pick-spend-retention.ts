import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { ReviewPickRetentionNotRegisteredError } from '#src/review-picks/errors.ts';
import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import { DailySpendRetention } from '#src/spend/services/daily-spend-retention/daily-spend-retention.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const reviewPickSpendRetentionPropsSchema = z.object({
  spend: z.custom<Pick<ReviewPickSpendRepository, 'deleteSpentBefore'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
});

/** Review pick spend is kept for the current budget month and the one before it; the budget only ever reads the current month. */
export interface ReviewPickSpendRetention {
  /** Deletes spend from before the start of the previous budget month and says how many rows went. */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC, alongside the other budgets' spend. */
export class DbosReviewPickSpendRetention
  implements ReviewPickSpendRetention, WorkflowModule
{
  private readonly retention: DailySpendRetention;

  constructor(props: z.input<typeof reviewPickSpendRetentionPropsSchema>) {
    const parsed = reviewPickSpendRetentionPropsSchema.parse(props);
    this.retention = new DailySpendRetention({
      spend: parsed.spend,
      workspaces: parsed.workspaces,
      workspaceTimeZones: parsed.workspaceTimeZones,
      workflowName: 'reviewPickSpendRetention',
      stepName: 'reviewPickSpendPrune',
      scheduleName: 'review-pick-spend-retention-daily',
      spendLabel: 'review pick spend rows',
      notRegistered: () => new ReviewPickRetentionNotRegisteredError(),
    });
  }

  prune(props: { now: Date }): Promise<number> {
    return this.retention.prune(props);
  }

  activate(): Promise<void> {
    return this.retention.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
  }
}
