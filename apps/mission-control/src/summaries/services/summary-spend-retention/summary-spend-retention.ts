import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { SummaryRetentionNotRegisteredError } from '#src/summaries/errors.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import { DailySpendRetention } from '#src/spend/services/daily-spend-retention/daily-spend-retention.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const summarySpendRetentionPropsSchema = z.object({
  spend: z.custom<Pick<SummarySpendRepository, 'deleteSpentBefore'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
});

/** Summary spend is kept for the current budget month and the one before it; the budget only ever reads the current month. */
export interface SummarySpendRetention {
  /** Deletes spend from before the start of the previous budget month and says how many rows went. */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC, alongside the briefing's spend. */
export class DbosSummarySpendRetention
  implements SummarySpendRetention, WorkflowModule
{
  private readonly retention: DailySpendRetention;

  constructor(props: z.input<typeof summarySpendRetentionPropsSchema>) {
    const parsed = summarySpendRetentionPropsSchema.parse(props);
    this.retention = new DailySpendRetention({
      spend: parsed.spend,
      workspaces: parsed.workspaces,
      workspaceTimeZones: parsed.workspaceTimeZones,
      workflowName: 'summarySpendRetention',
      stepName: 'summarySpendPrune',
      scheduleName: 'summary-spend-retention-daily',
      spendLabel: 'summary spend rows',
      notRegistered: () => new SummaryRetentionNotRegisteredError(),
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
