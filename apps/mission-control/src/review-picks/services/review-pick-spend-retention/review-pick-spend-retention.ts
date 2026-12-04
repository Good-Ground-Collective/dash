import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { ReviewPickRetentionNotRegisteredError } from '#src/review-picks/errors.ts';
import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';

const retentionScheduleName = 'review-pick-spend-retention-daily';

const reviewPickSpendRetentionPropsSchema = z.object({
  spend: z.custom<Pick<ReviewPickSpendRepository, 'deleteSpentBefore'>>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Review pick spend is kept for the current budget month and the one before it; the budget only ever reads the current month. */
export interface ReviewPickSpendRetention {
  /** Deletes spend from before the start of the previous budget month and says how many rows went. */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC, alongside the other budgets' spend. */
export class DbosReviewPickSpendRetention
  implements ReviewPickSpendRetention, WorkflowModule
{
  private readonly spend: Pick<ReviewPickSpendRepository, 'deleteSpentBefore'>;
  private readonly ownerTimeZone: OwnerTimeZoneReader;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof reviewPickSpendRetentionPropsSchema>) {
    const parsed = reviewPickSpendRetentionPropsSchema.parse(props);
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
      throw new ReviewPickRetentionNotRegisteredError();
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
          name: 'reviewPickSpendPrune',
        });
        if (pruned > 0) {
          DBOS.logger.info(`Deleted ${pruned} review pick spend rows`);
        }
      },
      { name: 'reviewPickSpendRetention' },
    );
  }
}
