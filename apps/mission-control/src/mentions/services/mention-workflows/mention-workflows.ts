import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { MentionsNotRegisteredError } from '#src/mentions/errors.ts';
import type { MentionSyncOutcome } from '#src/mentions/contracts/mention-sync-outcome.ts';
import type { MentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'mention-sync';
export const mentionSyncScheduleName = 'mention-sync-every-10-minutes';

/** Provider errors are caught inside a connection read, so a retry follows a database failure, and each retry repeats the whole read, so the attempts stay few. */
const workStepRetries = {
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
};

const mentionWorkflowsPropsSchema = z.object({
  sync: z.custom<MentionSync>(),
});

type ConnectionWorkflow = (connectionId: string) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable reads of each guest connection's mentions, every 10 minutes. The schedule enqueues
 * one workflow per connection on a queue that reads two connections at a time. A connection
 * whose read is still queued or running is not enqueued again, so two reads of one connection
 * never overlap. A connection paused by its provider's rate limit is skipped inside its workflow.
 */
export class MentionWorkflows implements WorkflowModule {
  private readonly sync: MentionSync;
  private registered: {
    connection: ConnectionWorkflow;
    scheduled: ScheduledWorkflow;
  } | null = null;

  constructor(props: z.input<typeof mentionWorkflowsPropsSchema>) {
    this.sync = mentionWorkflowsPropsSchema.parse(props).sync;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new MentionsNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 2 });
    await DBOS.applySchedules([
      {
        scheduleName: mentionSyncScheduleName,
        workflowFn: this.registered.scheduled,
        schedule: '0 */10 * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    const connection = DBOS.registerWorkflow(
      async (connectionId: string) => {
        const outcome = await DBOS.runStep(
          () => this.sync.syncConnection({ connectionId }),
          { ...workStepRetries, name: 'mentionSyncConnection' },
        );
        MentionWorkflows.log({ connectionId, outcome });
      },
      { name: 'mentionConnection' },
    );

    this.registered = {
      connection,
      scheduled: DBOS.registerWorkflow(
        async () => {
          const connectionIds = await DBOS.runStep(
            () => this.sync.dueConnectionIds(),
            { name: 'mentionConnections' },
          );
          for (const connectionId of connectionIds) {
            await DBOS.startWorkflow(connection, {
              queueName,
              enqueueOptions: {
                deduplicationID: `mention-sync-${connectionId}`,
              },
              duplicationPolicy: 'return-existing',
            })(connectionId);
          }
        },
        { name: 'mentionScheduled' },
      ),
    };
  }

  private static log(props: {
    connectionId: string;
    outcome: MentionSyncOutcome;
  }): void {
    if (props.outcome.status === 'failed') {
      DBOS.logger.warn(
        `Mention read of connection ${props.connectionId} failed: ${props.outcome.error}`,
      );
    }
  }
}
