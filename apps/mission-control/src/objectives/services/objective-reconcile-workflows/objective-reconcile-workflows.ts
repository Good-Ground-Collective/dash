import { DBOS, Debouncer } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { ObjectiveReconcileNotRegisteredError } from '#src/objectives/errors.ts';
import type { ObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import type {
  ObjectiveReconcile,
  ObjectiveSyncOutcome,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { FollowUpObjectiveRefreshRun } from '#src/objectives/services/objective-refresh-run/objective-refresh-run.ts';
import type {
  ObjectiveSyncAnnouncer,
  ObjectiveSyncEnding,
} from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'objective-reconcile';
const refreshQueueName = 'objective-refresh';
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
  announcer: z.custom<ObjectiveSyncAnnouncer>(),
  refreshDelaySeconds: z
    .number()
    .positive()
    .default(10)
    .describe(
      'How long a requested refresh waits, so a burst of changes to one connection is read once',
    ),
  refreshWindowSeconds: z
    .number()
    .positive()
    .default(300)
    .describe(
      'The least time between the starts of two reads of one connection that a requested refresh causes, counted from the last read whoever started it, so a busy tracker can’t spend the provider’s hourly budget',
    ),
});

type ConnectionWorkflow = (connectionId: string) => Promise<void>;
type PersonWorkflow = (userId: string) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable objective reads: every 15 minutes, for one person straight after they connect, for
 * a connection whose suspension lifted, and shortly after the tracker reports a change. Each
 * enqueues one workflow per connection on a queue that reads two connections at a time. A
 * connection whose read is still queued or running is not enqueued again; the later request
 * attaches to the earlier read, so two reads of one connection never overlap.
 *
 * A requested refresh waits in a debounce first: each further request for the connection
 * pushes the start back by the delay, up to a ceiling of one refresh window after the burst's
 * first request, so steady changes can't postpone it for ever, and the whole burst becomes one
 * refresh. The refresh then enqueues the read. If it finds an earlier read that has already
 * started, running or just finished, that read may have fetched before the change, so the
 * refresh waits for it to end and enqueues exactly one further read. However a read ends, its
 * announcer says so.
 *
 * Refreshes never start reads of one connection closer together than the refresh window, from
 * the start of the connection's last read, whoever started it. A request inside the window
 * waits for its end, and every request until then is part of the same refresh.
 *
 * A daily sweep of orphaned overlays runs beside the reads as a single step. It is not per
 * connection, because an orphan belongs to a person and a node, not to a connection.
 */
export class ObjectiveReconcileWorkflows implements WorkflowModule {
  private readonly reconcile: ObjectiveReconcile;
  private readonly orphans: ObjectiveOrphans;
  private readonly announcer: ObjectiveSyncAnnouncer;
  private readonly refreshDelaySeconds: number;
  private readonly refreshWindowSeconds: number;
  private readonly refreshRun = new FollowUpObjectiveRefreshRun();
  private registered: {
    connection: ConnectionWorkflow;
    scheduled: ScheduledWorkflow;
    orphanSweep: ScheduledWorkflow;
    person: PersonWorkflow;
    refresh: Debouncer<[string], void>;
  } | null = null;

  constructor(props: z.input<typeof objectiveReconcileWorkflowsPropsSchema>) {
    const parsed = objectiveReconcileWorkflowsPropsSchema.parse(props);
    this.reconcile = parsed.reconcile;
    this.orphans = parsed.orphans;
    this.announcer = parsed.announcer;
    this.refreshDelaySeconds = parsed.refreshDelaySeconds;
    this.refreshWindowSeconds = parsed.refreshWindowSeconds;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 2 });
    await DBOS.registerQueue(refreshQueueName);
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

  /**
   * Requests a read of the connection after a short delay, or when the refresh window since the
   * connection's last read ends, whichever is later. Requests for one connection until then are
   * one refresh, durable across a restart. If an earlier read has already started when the
   * refresh fires, one further read follows it; otherwise the refresh attaches to the queued
   * read.
   */
  async requestRefresh(props: { connectionId: string }): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    const windowWaitMs = await DBOS.runStep(
      () => this.windowWaitMs(props.connectionId),
      { ...workStepRetries, name: 'objectiveRefreshWindowOfRequest' },
    );
    await this.registered.refresh.debounce(
      `objective-refresh-${props.connectionId}`,
      Math.max(this.refreshDelaySeconds * 1000, windowWaitMs),
      props.connectionId,
    );
  }

  registerWorkflows(): void {
    const enqueue = async (connectionIds: readonly string[]) => {
      for (const connectionId of connectionIds) {
        await this.syncConnection({ connectionId });
      }
    };

    const connection = this.registerRead();
    const refresh = this.registerRefresh(connection);

    this.registered = {
      connection,
      refresh: new Debouncer({
        workflow: refresh,
        startWorkflowParams: { queueName: refreshQueueName },
        debounceTimeoutMs:
          Math.max(this.refreshDelaySeconds, this.refreshWindowSeconds) * 1000,
      }),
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

  /** How long until the refresh window since the connection's last read ends; 0 once it has, or when it was never read. */
  private async windowWaitMs(connectionId: string): Promise<number> {
    const lastAttemptedAt = await this.reconcile.lastAttemptedAt({
      connectionId,
    });
    return lastAttemptedAt === null
      ? 0
      : Math.max(
          0,
          lastAttemptedAt.getTime() +
            this.refreshWindowSeconds * 1000 -
            Date.now(),
        );
  }

  /**
   * The read workflow. A read that gives up after its retries is announced too, and the
   * workflow fails with the read's error even when that announcement fails.
   */
  private registerRead() {
    return DBOS.registerWorkflow(
      async (connectionId: string) => {
        let outcome: ObjectiveSyncOutcome;
        try {
          outcome = await DBOS.runStep(
            () => this.reconcile.syncConnection({ connectionId }),
            { ...workStepRetries, name: 'objectiveSyncConnection' },
          );
        } catch (thrown) {
          await this.announceAbandoned({ connectionId });
          throw thrown;
        }
        ObjectiveReconcileWorkflows.log({ connectionId, outcome });
        await this.announce({ connectionId, ending: outcome.status });
      },
      { name: 'objectiveReconcileConnection' },
    );
  }

  /** The refresh workflow: `FollowUpObjectiveRefreshRun` over durable reads of the connection. */
  private registerRefresh(connection: ConnectionWorkflow) {
    return DBOS.registerWorkflow(
      async (connectionId: string) => {
        await this.refreshRun.run({
          refreshId: DBOS.workflowID ?? connectionId,
          reads: {
            untilReadable: async () => {
              const waitMs = await DBOS.runStep(
                () => this.windowWaitMs(connectionId),
                { name: 'objectiveRefreshWindow' },
              );
              if (waitMs > 0) {
                await DBOS.sleepms(waitMs);
              }
            },
            start: async ({ workflowID }) => {
              const read = await this.startRead({
                connection,
                connectionId,
                workflowID,
              });
              return {
                workflowID: read.workflowID,
                status: () =>
                  DBOS.runStep(async () => (await read.getStatus())?.status, {
                    name: 'objectiveReadStatus',
                  }),
                settled: () => read.getResult().catch(() => undefined),
              };
            },
          },
        });
      },
      { name: 'objectiveRefreshConnection' },
    );
  }

  private async enqueueConnection(props: {
    connectionId: string;
  }): Promise<void> {
    if (this.registered === null) {
      throw new ObjectiveReconcileNotRegisteredError();
    }
    await this.startRead({
      connection: this.registered.connection,
      connectionId: props.connectionId,
    });
  }

  /**
   * Enqueues the read under the connection's deduplication key, or returns the read already
   * holding it.
   */
  private startRead(props: {
    connection: ConnectionWorkflow;
    connectionId: string;
    workflowID?: string;
  }) {
    const params: Parameters<typeof DBOS.startWorkflow>[1] = {
      queueName,
      enqueueOptions: {
        deduplicationID: `objective-reconcile-${props.connectionId}`,
      },
      duplicationPolicy: 'return-existing',
    };
    if (props.workflowID !== undefined) {
      params.workflowID = props.workflowID;
    }
    return DBOS.startWorkflow(props.connection, params)(props.connectionId);
  }

  /** Logs a failed announcement, so it can't replace the error of the read it reports. */
  private async announceAbandoned(props: {
    connectionId: string;
  }): Promise<void> {
    try {
      await this.announce({
        connectionId: props.connectionId,
        ending: 'abandoned',
      });
    } catch (thrown) {
      DBOS.logger.warn(
        `Announcing the abandoned read of connection ${props.connectionId} failed: ${String(thrown)}`,
      );
    }
  }

  private async announce(props: {
    connectionId: string;
    ending: ObjectiveSyncEnding;
  }): Promise<void> {
    await DBOS.runStep(() => this.announcer.announce(props), {
      ...workStepRetries,
      name: 'objectiveSyncAnnounce',
    });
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
