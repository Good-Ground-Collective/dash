import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { OwnerTimeZoneReader } from '#src/briefing/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/briefing/services/budget-month/budget-month.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { SummaryRetentionNotRegisteredError } from '#src/summaries/errors.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';

const retentionScheduleName = 'summary-spend-retention-daily';

const summarySpendRetentionPropsSchema = z.object({
  spend: z.custom<Pick<SummarySpendRepository, 'deleteSpentBefore'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Summary spend is kept for the current budget month and the one before it; the budget only ever reads the current month. */
export interface SummarySpendRetention {
  /** Deletes spend from before the start of the previous budget month and says how many rows went. */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC, alongside the briefing's spend. */
export class DbosSummarySpendRetention
  implements SummarySpendRetention, WorkflowModule
{
  private readonly spend: Pick<SummarySpendRepository, 'deleteSpentBefore'>;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof summarySpendRetentionPropsSchema>) {
    const parsed = summarySpendRetentionPropsSchema.parse(props);
    this.spend = parsed.spend;
    this.ownerTimeZone = parsed.ownerTimeZone;
  }

  async prune(props: { now: Date }): Promise<number> {
    const timeZone = await this.ownerTimeZone.zone();
    const { startsAt } = BudgetMonth.of({ now: props.now, timeZone });
    const previous = BudgetMonth.of({
      now: new Date(startsAt.getTime() - 1),
      timeZone,
    });

    return this.spend.deleteSpentBefore({ cutoff: previous.startsAt });
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new SummaryRetentionNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName: retentionScheduleName,
        workflowFn: this.scheduled,
        schedule: '0 0 4 * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const pruned = await DBOS.runStep(() => this.prune({ now: firedAt }), {
          name: 'summarySpendPrune',
        });
        if (pruned > 0) {
          DBOS.logger.info(`Deleted ${pruned} summary spend rows`);
        }
      },
      { name: 'summarySpendRetention' },
    );
  }
}
