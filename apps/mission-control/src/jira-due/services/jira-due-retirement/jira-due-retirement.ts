import { DBOS } from '@dbos-inc/dbos-sdk';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

/** The schedule that read each Jira connection's due issues for Needs you. DBOS keeps firing a stored schedule whose workflow is gone, so activation deletes it. */
export const retiredJiraDueScheduleName = 'jira-due-sync-every-15-minutes';

/** The queue the retired schedule enqueued one read per connection on. */
export const retiredJiraDueQueueName = 'jira-due-sync';

/** The retired workflows: the scheduled fan-out and the per-connection read. */
export const retiredJiraDueWorkflowNames = [
  'jiraDueScheduled',
  'jiraDueConnection',
];

const unfinishedStatuses = ['ENQUEUED', 'DELAYED', 'PENDING'] as const;

/** Ends the due-Jira read that Needs you no longer shows, by deleting the schedule earlier deploys stored and cancelling the reads it left queued, so they never reach the stranded-workflow sweep. */
export class JiraDueRetirement implements WorkflowModule {
  registerWorkflows(): void {}

  async activate(): Promise<void> {
    if ((await DBOS.getSchedule(retiredJiraDueScheduleName)) !== null) {
      await DBOS.deleteSchedule(retiredJiraDueScheduleName);
    }

    const [onQueue, byName] = await Promise.all([
      DBOS.listWorkflows({
        queueName: retiredJiraDueQueueName,
        status: [...unfinishedStatuses],
        loadInput: false,
        loadOutput: false,
      }),
      DBOS.listWorkflows({
        workflowName: retiredJiraDueWorkflowNames,
        status: [...unfinishedStatuses],
        loadInput: false,
        loadOutput: false,
      }),
    ]);
    const leftover = new Set(
      [...onQueue, ...byName].map(({ workflowID }) => workflowID),
    );
    for (const workflowID of leftover) {
      await DBOS.cancelWorkflow(workflowID);
    }
  }
}
