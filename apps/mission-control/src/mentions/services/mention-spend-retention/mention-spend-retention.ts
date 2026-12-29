import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { MentionSpendRetentionNotRegisteredError } from '#src/mentions/errors.ts';
import type { MentionSpendRepository } from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import { DailySpendRetention } from '#src/spend/services/daily-spend-retention/daily-spend-retention.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const mentionSpendRetentionPropsSchema = z.object({
  spend: z.custom<Pick<MentionSpendRepository, 'deleteSpentBefore'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
});

/**
 * Mention spend is kept for the current budget month and the one before it; the budget only ever
 * reads the current month.
 */
export interface MentionSpendRetention {
  /**
   * Deletes spend from before the start of the previous budget month and says how many rows went.
   */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC, alongside the other budgets' spend. */
export class DbosMentionSpendRetention
  implements MentionSpendRetention, WorkflowModule
{
  private readonly retention: DailySpendRetention;

  constructor(props: z.input<typeof mentionSpendRetentionPropsSchema>) {
    const parsed = mentionSpendRetentionPropsSchema.parse(props);
    this.retention = new DailySpendRetention({
      spend: parsed.spend,
      workspaces: parsed.workspaces,
      workspaceTimeZones: parsed.workspaceTimeZones,
      workflowName: 'mentionSpendRetention',
      stepName: 'mentionSpendPrune',
      scheduleName: 'mention-spend-retention-daily',
      spendLabel: 'mention spend rows',
      notRegistered: () => new MentionSpendRetentionNotRegisteredError(),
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
