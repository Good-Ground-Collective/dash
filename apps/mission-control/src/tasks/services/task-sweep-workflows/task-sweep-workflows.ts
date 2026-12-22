import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { TaskWorkflowsNotRegisteredError } from '#src/tasks/errors.ts';
import type { TaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';

export const taskSweepScheduleName = 'task-sweep-every-minute';

const dbosTaskSweepWorkflowsPropsSchema = z.object({
  sweep: z.custom<TaskSweep>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Every minute, ends the research tasks whose bench went quiet, ran past the time limit or was removed, so no task is held forever by a bench that is gone. It is a scheduled sweep rather than one long workflow per task because a deploy restarts unfinished workflows from the beginning. */
export class DbosTaskSweepWorkflows implements WorkflowModule {
  private readonly sweep: TaskSweep;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof dbosTaskSweepWorkflowsPropsSchema>) {
    this.sweep = dbosTaskSweepWorkflowsPropsSchema.parse(props).sweep;
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new TaskWorkflowsNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName: taskSweepScheduleName,
        workflowFn: this.scheduled,
        schedule: '0 * * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const ended = await DBOS.runStep(
          () => this.sweep.run({ now: firedAt }),
          { name: 'taskSweepEnding' },
        );
        if (ended > 0) {
          DBOS.logger.info(`Ended ${ended} research tasks nobody was running`);
        }
      },
      { name: 'taskSweep' },
    );
  }
}
