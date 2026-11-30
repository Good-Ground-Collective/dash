import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { JiraDueNotRegisteredError } from '#src/jira-due/errors.ts';
import type {
  JiraDueSync,
  JiraDueSyncOutcome,
} from '#src/jira-due/services/jira-due-sync/jira-due-sync.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'jira-due-sync';
export const jiraDueSyncScheduleName = 'jira-due-sync-every-15-minutes';

/** Tracker errors are caught inside a connection read, so a retry follows a database failure, and each retry repeats the whole read, so the attempts stay few. */
const workStepRetries = {
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
};

const jiraDueWorkflowsPropsSchema = z.object({
  sync: z.custom<JiraDueSync>(),
});

type ConnectionWorkflow = (connectionId: string) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable reads of each Jira connection's due issues, every 15 minutes. The schedule enqueues
 * one workflow per connection on a queue that reads two connections at a time. A connection
 * whose read is still queued or running is not enqueued again, so two reads of one connection
 * never overlap. A connection paused by Jira's rate limit is skipped inside its workflow.
 */
export class JiraDueWorkflows implements WorkflowModule {
  private readonly sync: JiraDueSync;
  private registered: {
    connection: ConnectionWorkflow;
    scheduled: ScheduledWorkflow;
  } | null = null;

  constructor(props: z.input<typeof jiraDueWorkflowsPropsSchema>) {
    this.sync = jiraDueWorkflowsPropsSchema.parse(props).sync;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new JiraDueNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 2 });
    await DBOS.applySchedules([
      {
        scheduleName: jiraDueSyncScheduleName,
        workflowFn: this.registered.scheduled,
        schedule: '0 */15 * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    const connection = DBOS.registerWorkflow(
      async (connectionId: string) => {
        const outcome = await DBOS.runStep(
          () => this.sync.syncConnection({ connectionId }),
          { ...workStepRetries, name: 'jiraDueSyncConnection' },
        );
        JiraDueWorkflows.log({ connectionId, outcome });
      },
      { name: 'jiraDueConnection' },
    );

    this.registered = {
      connection,
      scheduled: DBOS.registerWorkflow(
        async () => {
          const connectionIds = await DBOS.runStep(
            () => this.sync.dueConnectionIds(),
            { name: 'jiraDueConnections' },
          );
          for (const connectionId of connectionIds) {
            await DBOS.startWorkflow(connection, {
              queueName,
              enqueueOptions: {
                deduplicationID: `jira-due-sync-${connectionId}`,
              },
              duplicationPolicy: 'return-existing',
            })(connectionId);
          }
        },
        { name: 'jiraDueScheduled' },
      ),
    };
  }

  private static log(props: {
    connectionId: string;
    outcome: JiraDueSyncOutcome;
  }): void {
    if (props.outcome.status === 'failed') {
      DBOS.logger.warn(
        `Jira due-issue read of connection ${props.connectionId} failed: ${props.outcome.error}`,
      );
    }
  }
}
