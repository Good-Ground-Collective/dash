import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectivesSyncedEventSchema,
  objectivesSyncedEventType,
} from '#src/objectives/contracts/objectives-live-events.ts';
import { ObjectiveReconcileNotRegisteredError } from '#src/objectives/errors.ts';
import type { ObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import type {
  ObjectiveReconcile,
  ObjectiveSyncOutcome,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'objective-reconcile';
const scheduleName = 'objective-reconcile-every-15-minutes';
const orphanSweepScheduleName = 'objective-orphan-sweep-daily';

/**
 * Retries for a step that does the real work, wherever it starts. Tracker errors are caught
 * inside a connection read, so a retry follows a database failure, and each retry repeats the
 * whole tracker read, so the attempts stay few. The orphan sweep reuses them.
 */
const workStepRetries = {
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
};

const objectiveReconcileWorkflowsPropsSchema = z.object({
  reconcile: z.custom<ObjectiveReconcile>(),
  orphans: z.custom<ObjectiveOrphans>(),
  liveEvents: z.custom<LiveEvents>(),
  refreshDelaySeconds: z
    .number()
    .positive()
    .default(10)
    .describe(
      'How long a requested refresh waits, so a burst of changes to one connection is read once',
    ),
});

interface ConnectionEnqueueOptions {
  deduplicationID: string;
  delaySeconds?: number;
}

type ConnectionWorkflow = (connectionId: string) => Promise<void>;
type PersonWorkflow = (userId: string) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable objective reads: every 15 minutes, for one person straight after they connect, for
 * a connection whose suspension lifted, and shortly after the tracker reports a change. Each enqueues one workflow per connection on a
 * queue that reads two connections at a time. A connection whose read is still queued or
 * running is not enqueued again; the later request attaches to the earlier read. A requested
 * refresh is enqueued with a short delay, so the changes of a burst attach to one read that
 * starts after the last of them. A read that stored new objectives tells every open browser.
 *
 * A daily sweep of orphaned overlays runs beside the reads as a single step. It is not per
 * connection, because an orphan belongs to a person and a node, not to a connection.
 */
export class ObjectiveReconcileWorkflows implements WorkflowModule {
  private readonly reconcile: ObjectiveReconcile;
  private readonly orphans: ObjectiveOrphans;
  private readonly liveEvents: LiveEvents;
  private readonly refreshDelaySeconds: number;
  private registered: {
    connection: ConnectionWorkflow;
    scheduled: ScheduledWorkflow;
    orphanSweep: ScheduledWorkflow;
    person: PersonWorkflow;
  } | null = null;

  constructor(props: z.input<typeof objectiveReconcileWorkflowsPropsSchema>) {
    const parsed = objectiveReconcileWorkflowsPropsSchema.parse(props);
    this.reconcile = parsed.reconcile;
    this.orphans = parsed.orphans;
    this.liveEvents = parsed.liveEvents;
    this.refreshDelaySeconds = parsed.refreshDelaySeconds;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 2 });
    await DBOS.applySchedules([
      {
        scheduleName,
        workflowFn: this.registered.scheduled,
        schedule: '0 */15 * * * *',
      },
      {
        scheduleName: orphanSweepScheduleName,
        workflowFn: this.registered.orphanSweep,
        schedule: '0 30 4 * * *',
      },
    ]);
  }

  /** Starts reading the tracker of every connection `userId` made, without waiting for it. */
  async syncPerson(props: { userId: string }): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    await DBOS.startWorkflow(this.registered.person, { queueName })(
      props.userId,
    );
  }

  /** Enqueues a read of the connection unless one is already queued or running; the request then attaches to that read. */
  async syncConnection(props: { connectionId: string }): Promise<void> {
    await this.enqueueConnection({ connectionId: props.connectionId });
  }

  /** Like `syncConnection`, but the read starts after a short delay, so a burst of requests is one read that sees all of them. */
  async requestRefresh(props: { connectionId: string }): Promise<void> {
    await this.enqueueConnection({
      connectionId: props.connectionId,
      delaySeconds: this.refreshDelaySeconds,
    });
  }

  registerWorkflows(): void {
    const enqueue = async (connectionIds: readonly string[]) => {
      for (const connectionId of connectionIds) {
        await this.syncConnection({ connectionId });
      }
    };

    this.registered = {
      connection: DBOS.registerWorkflow(
        async (connectionId: string) => {
          const outcome = await DBOS.runStep(
            () => this.reconcile.syncConnection({ connectionId }),
            { ...workStepRetries, name: 'objectiveSyncConnection' },
          );
          ObjectiveReconcileWorkflows.log({ connectionId, outcome });
          this.announce({ connectionId, outcome });
        },
        { name: 'objectiveReconcileConnection' },
      ),
      person: DBOS.registerWorkflow(
        async (userId: string) => {
          await enqueue(
            await DBOS.runStep(
              () => this.reconcile.connectionIdsOf({ userId }),
              { name: 'objectiveConnectionsOfPerson' },
            ),
          );
        },
        { name: 'objectiveReconcilePerson' },
      ),
      scheduled: DBOS.registerWorkflow(
        async () => {
          await enqueue(
            await DBOS.runStep(() => this.reconcile.dueConnectionIds(), {
              name: 'objectiveDueConnections',
            }),
          );
        },
        { name: 'objectiveReconcileScheduled' },
      ),
      orphanSweep: DBOS.registerWorkflow(
        async (firedAt: Date) => {
          await DBOS.runStep(() => this.orphans.sweep({ now: firedAt }), {
            ...workStepRetries,
            name: 'objectiveOrphanSweep',
          });
        },
        { name: 'objectiveOrphanSweep' },
      ),
    };
  }

  private async enqueueConnection(props: {
    connectionId: string;
    delaySeconds?: number;
  }): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    const enqueueOptions: ConnectionEnqueueOptions = {
      deduplicationID: `objective-reconcile-${props.connectionId}`,
    };
    if (props.delaySeconds !== undefined) {
      enqueueOptions.delaySeconds = props.delaySeconds;
    }

    await DBOS.startWorkflow(this.registered.connection, {
      queueName,
      enqueueOptions,
      duplicationPolicy: 'return-existing',
    })(props.connectionId);
  }

  private announce(props: {
    connectionId: string;
    outcome: ObjectiveSyncOutcome;
  }): void {
    if (props.outcome.status === 'synced') {
      this.liveEvents.publish({
        type: objectivesSyncedEventType,
        audience: { kind: 'workspace' },
        data: objectivesSyncedEventSchema.parse({
          connectionId: props.connectionId,
        }),
      });
    }
  }

  private static log(props: {
    connectionId: string;
    outcome: ObjectiveSyncOutcome;
  }): void {
    if (props.outcome.status === 'failed') {
      DBOS.logger.warn(
        `Objective reconcile of connection ${props.connectionId} failed: ${props.outcome.error}`,
      );
    }
  }
}
