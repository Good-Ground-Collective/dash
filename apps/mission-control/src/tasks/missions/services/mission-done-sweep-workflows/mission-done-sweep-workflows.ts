import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { TaskWorkflowsNotRegisteredError } from '#src/tasks/errors.ts';
import type { MissionDoneSweep } from '#src/tasks/missions/services/mission-done-sweep/mission-done-sweep.ts';

export const missionDoneSweepScheduleName = 'mission-done-sweep-every-minute';

const dbosMissionDoneSweepWorkflowsPropsSchema = z.object({
  sweep: z.custom<MissionDoneSweep>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Every minute, at the task sweep's interval, stops the missions whose objective is finished. */
export class DbosMissionDoneSweepWorkflows implements WorkflowModule {
  private readonly sweep: MissionDoneSweep;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof dbosMissionDoneSweepWorkflowsPropsSchema>) {
    this.sweep = dbosMissionDoneSweepWorkflowsPropsSchema.parse(props).sweep;
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new TaskWorkflowsNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName: missionDoneSweepScheduleName,
        workflowFn: this.scheduled,
        schedule: '0 * * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async () => {
        const stopped = await DBOS.runStep(() => this.sweep.run(), {
          name: 'missionDoneSweepStopping',
        });
        if (stopped > 0) {
          DBOS.logger.info(`Stopped ${stopped} missions whose objective ended`);
        }
      },
      { name: 'missionDoneSweep' },
    );
  }
}
