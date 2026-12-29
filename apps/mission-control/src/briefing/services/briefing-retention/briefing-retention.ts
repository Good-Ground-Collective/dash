import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { BriefingNotRegisteredError } from '#src/briefing/errors.ts';
import type { BriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const retentionScheduleName = 'briefing-retention-daily';
const retentionMilliseconds = 30 * 24 * 60 * 60 * 1000;

const briefingRetentionPropsSchema = z.object({
  briefings: z.custom<BriefingRepository>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Briefing runs are kept for 30 days, and longer while they count toward any workspace's current
 * budget month, so pruning can't lower a month's spend.
 */
export interface BriefingRetention {
  /**
   * Deletes runs older than both 30 days before `now` and the start of the current budget month
   * of every workspace, each in its own zone, and says how many went.
   */
  prune(props: { now: Date }): Promise<number>;
}

/** Prunes once a day, at 04:00 UTC. */
export class DbosBriefingRetention
  implements BriefingRetention, WorkflowModule
{
  private readonly briefings: BriefingRepository;
  private readonly workspaces: Pick<WorkspaceRepository, 'ids'>;
  private readonly workspaceTimeZones: WorkspaceTimeZoneReader;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof briefingRetentionPropsSchema>) {
    const parsed = briefingRetentionPropsSchema.parse(props);
    this.briefings = parsed.briefings;
    this.workspaces = parsed.workspaces;
    this.workspaceTimeZones = parsed.workspaceTimeZones;
  }

  async prune(props: { now: Date }): Promise<number> {
    let cutoff = new Date(props.now.getTime() - retentionMilliseconds);
    for (const workspaceId of await this.workspaces.ids()) {
      const { startsAt } = BudgetMonth.of({
        now: props.now,
        timeZone: await this.workspaceTimeZones.zone({ workspaceId }),
      });
      if (startsAt < cutoff) {
        cutoff = startsAt;
      }
    }

    return this.briefings.deleteStartedBefore({ cutoff });
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new BriefingNotRegisteredError();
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
          name: 'briefingPrune',
        });
        if (pruned > 0) {
          DBOS.logger.info(`Deleted ${pruned} briefing runs`);
        }
      },
      { name: 'briefingRetention' },
    );
  }
}
