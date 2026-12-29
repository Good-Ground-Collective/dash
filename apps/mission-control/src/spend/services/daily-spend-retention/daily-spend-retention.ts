import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const dailyAtFourUtc = '0 0 4 * * *';

interface SpentBeforeDeleter {
  deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number>;
}

const dailySpendRetentionPropsSchema = z.object({
  spend: z.custom<SpentBeforeDeleter>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  workflowName: z.string().min(1),
  stepName: z.string().min(1),
  scheduleName: z.string().min(1),
  spendLabel: z
    .string()
    .min(1)
    .describe('Names the rows in the log line, as in "summary spend rows".'),
  notRegistered: z
    .function({ input: [], output: z.instanceof(Error) })
    .describe('Makes the error thrown when activated before registering.'),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Each workspace keeps its spend for its current budget month and the one before it, in its own
 * time zone; a budget only ever reads the current month. Prunes once a day, at 04:00 UTC, as a
 * durable scheduled workflow.
 */
export class DailySpendRetention implements WorkflowModule {
  private readonly props: z.output<typeof dailySpendRetentionPropsSchema>;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof dailySpendRetentionPropsSchema>) {
    this.props = dailySpendRetentionPropsSchema.parse(props);
  }

  /**
   * Deletes each workspace's spend from before the start of its previous budget month and says
   * how many rows went.
   */
  async prune(props: { now: Date }): Promise<number> {
    let pruned = 0;
    for (const workspaceId of await this.props.workspaces.ids()) {
      pruned += await this.props.spend.deleteSpentBefore({
        workspaceId,
        cutoff: await this.cutoff({ workspaceId, now: props.now }),
      });
    }
    return pruned;
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw this.props.notRegistered();
    }
    await DBOS.applySchedules([
      {
        scheduleName: this.props.scheduleName,
        workflowFn: this.scheduled,
        schedule: dailyAtFourUtc,
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const pruned = await DBOS.runStep(() => this.prune({ now: firedAt }), {
          name: this.props.stepName,
        });
        if (pruned > 0) {
          DBOS.logger.info(`Deleted ${pruned} ${this.props.spendLabel}`);
        }
      },
      { name: this.props.workflowName },
    );
  }

  private async cutoff(props: {
    workspaceId: string;
    now: Date;
  }): Promise<Date> {
    const timeZone = await this.props.workspaceTimeZones.zone(props);
    const { startsAt } = BudgetMonth.of({ now: props.now, timeZone });
    return BudgetMonth.of({ now: new Date(startsAt.getTime() - 1), timeZone })
      .startsAt;
  }
}
