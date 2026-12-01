import { DBOS, type WorkflowStatus } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  ReconcileNotRegisteredError,
  ReconcileOutsideWorkflowError,
} from '#src/github-feed/errors.ts';
import type {
  GithubReconcile,
  StaleConnection,
  SyncOutcome,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { GithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import type { GithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'github-reconcile';
const scheduleName = 'github-reconcile-every-15-minutes';
/** Least time from one read of a connection starting to a follow-up read of it starting, so steady webhook traffic neither spends the installation's GitHub rate limit nor keeps the queue's two slots busy. */
const minReadGapMs = 60_000;

/** Twice the schedule interval, and well past the read timeout: a read still running this long after it started has stopped making progress, so it no longer stands in for a new one. */
const maxRunningHolderMs = 2 * 15 * 60_000;

const githubReconcileWorkflowsPropsSchema = z.object({
  reconcile: z.custom<GithubReconcile>(),
  syncRequests:
    z.custom<
      Pick<GithubSyncRequests, 'requestedSince' | 'connectionIdsAwaitingRead'>
    >(),
  announcement: z.custom<GithubFeedAnnouncement>(),
  readTimeoutMs: z
    .number()
    .positive()
    .default(10 * 60_000)
    .describe(
      'Longest a connection read may run once started; past it the read is cancelled, so a hung read cannot keep later reads of that connection from being enqueued.',
    ),
});

/**
 * Retries for a connection read, wherever it starts: scheduled, after connecting, or from a
 * webhook. Provider errors are caught inside the read, so a retry follows a database failure,
 * and each retry repeats the whole GitHub read, so the attempts stay few.
 */
const readStepRetries = {
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 1,
  backoffRate: 2,
};

/** Reads a connection again on request, from inside or outside a workflow. */
export interface ConnectionReads {
  /** Enqueues a read of the connection unless one is already waiting out the gap, queued or running; the request then attaches to that read, which may start up to a minute later. */
  syncConnection(props: { connectionId: string }): Promise<void>;
}

type ConnectionWorkflow = (connectionId: string) => Promise<void>;
type FollowUpWorkflow = (props: {
  connectionId: string;
  readWorkflowId: string;
  startedAt: number;
}) => Promise<void>;
type EnqueueOptions = NonNullable<
  NonNullable<Parameters<typeof DBOS.startWorkflow>[1]>['enqueueOptions']
>;
type PersonWorkflow = (userId: string) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable reconcile runs: every 15 minutes, for one person straight after they connect, and
 * for a connection GitHub reports a change in. Each enqueues one workflow per connection on a
 * queue that reads two connections at a time, so a burst never fans out unbounded against
 * GitHub. A connection whose read is still queued or running is not enqueued again; the later
 * request attaches to the earlier read, but only one of the running deploy: a read an earlier
 * deploy left queued is never started by this one, so it must not hold the connection. A change
 * reported while a read runs may be missed by it, so once each read has finished a follow-up
 * checks for a change reported after the read started, and enqueues one more read if there was
 * one. That read waits until a minute after the earlier one started, and requests made while it
 * waits attach to it.
 */
export class GithubReconcileWorkflows
  implements ConnectionReads, WorkflowModule
{
  private readonly reconcile: GithubReconcile;
  private readonly syncRequests: Pick<
    GithubSyncRequests,
    'requestedSince' | 'connectionIdsAwaitingRead'
  >;
  private readonly announcement: GithubFeedAnnouncement;
  private readonly readTimeoutMs: number;
  private registered: {
    connection: ConnectionWorkflow;
    scheduled: ScheduledWorkflow;
    person: PersonWorkflow;
  } | null = null;

  constructor(props: z.input<typeof githubReconcileWorkflowsPropsSchema>) {
    const parsed = githubReconcileWorkflowsPropsSchema.parse(props);
    this.reconcile = parsed.reconcile;
    this.syncRequests = parsed.syncRequests;
    this.announcement = parsed.announcement;
    this.readTimeoutMs = parsed.readTimeoutMs;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new ReconcileNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 2 });
    await DBOS.applySchedules([
      {
        scheduleName,
        workflowFn: this.registered.scheduled,
        schedule: '0 */15 * * * *',
      },
    ]);
    await this.readConnectionsAwaitingRead();
  }

  /**
   * After a deploy, reads every connection GitHub reported a change in that no stored read has
   * covered. A read or follow-up the previous version left waiting belongs to that version, so
   * nothing here would start it for minutes; the report outlives it, so it is the report that
   * says what still needs reading. Only the version holding "latest" does this, because a
   * container that no longer holds it is about to stop. Reads go through the usual queue, so the
   * rate-limit pause still applies.
   */
  async readConnectionsAwaitingRead(): Promise<void> {
    const latest = await DBOS.getLatestApplicationVersion();
    if (latest.versionName !== DBOS.applicationVersion) {
      return;
    }
    for (const connectionId of await this.syncRequests.connectionIdsAwaitingRead()) {
      await this.syncConnection({ connectionId });
    }
  }

  /** Starts reading every GitHub connection `userId` made, without waiting for it. */
  async syncPerson(props: { userId: string }): Promise<void> {
    if (this.registered === null) {
      throw new ReconcileNotRegisteredError();
    }
    await DBOS.startWorkflow(this.registered.person, { queueName })(
      props.userId,
    );
  }

  async syncConnection(props: { connectionId: string }): Promise<void> {
    await this.enqueueRead({ connectionId: props.connectionId, delayMs: 0 });
  }

  registerWorkflows(): void {
    const followUp = this.registerFollowUp();
    const connection: ConnectionWorkflow = DBOS.registerWorkflow(
      async (connectionId: string) => {
        const startedAt = await DBOS.now();
        const outcome = await DBOS.runStep(
          () => this.reconcile.syncConnection({ connectionId }),
          { ...readStepRetries, name: 'githubSyncConnection' },
        );
        GithubReconcileWorkflows.log({ connectionId, outcome });
        this.announcement.announce({ connectionId, outcome });

        const readWorkflowId = DBOS.workflowID;
        if (readWorkflowId === undefined) {
          throw new ReconcileOutsideWorkflowError();
        }
        await DBOS.startWorkflow(followUp, {
          workflowID: `${readWorkflowId}-follow-up`,
          timeoutMS: null,
        })({ connectionId, readWorkflowId, startedAt });
      },
      { name: 'githubReconcileConnection' },
    );
    const enqueue = async (connectionIds: readonly string[]) => {
      for (const connectionId of connectionIds) {
        await this.syncConnection({ connectionId });
      }
    };

    this.registered = {
      connection,
      person: DBOS.registerWorkflow(
        async (userId: string) => {
          await enqueue(
            await DBOS.runStep(
              () => this.reconcile.connectionIdsOf({ userId }),
              { name: 'githubConnectionsOfPerson' },
            ),
          );
        },
        { name: 'githubReconcilePerson' },
      ),
      scheduled: DBOS.registerWorkflow(
        async () => {
          const stale = await DBOS.runStep(
            () => this.reconcile.staleConnections(),
            { name: 'githubStaleConnections' },
          );
          const now = await DBOS.now();
          for (const connection of stale) {
            GithubReconcileWorkflows.logStale({ connection, now });
          }
          await enqueue(
            await DBOS.runStep(() => this.reconcile.dueConnectionIds(), {
              name: 'githubDueConnections',
            }),
          );
        },
        { name: 'githubReconcileScheduled' },
      ),
    };
  }

  /** Waits for the read to finish, because until it has, enqueueing another read attaches to it. It is started without a deadline, so it does not inherit the read's timeout and is not cancelled while it waits for a slow read. */
  private registerFollowUp(): FollowUpWorkflow {
    return DBOS.registerWorkflow(
      async (props: {
        connectionId: string;
        readWorkflowId: string;
        startedAt: number;
      }) => {
        await DBOS.getResult(props.readWorkflowId);
        const changed = await DBOS.runStep(
          () =>
            this.syncRequests.requestedSince({
              connectionId: props.connectionId,
              since: new Date(props.startedAt),
            }),
          { name: 'githubSyncRequestedSince' },
        );
        if (changed) {
          const now = await DBOS.now();
          await this.enqueueRead({
            connectionId: props.connectionId,
            delayMs: props.startedAt + minReadGapMs - now,
          });
        }
      },
      { name: 'githubReconcileFollowUp' },
    );
  }

  /** Enqueues a read that waits `delayMs` before it can start, unless one is already waiting, queued or running. */
  private async enqueueRead(props: {
    connectionId: string;
    delayMs: number;
  }): Promise<void> {
    if (this.registered === null) {
      throw new ReconcileNotRegisteredError();
    }
    const { connection } = this.registered;
    const enqueueOptions: EnqueueOptions = {
      deduplicationID: `github-reconcile-${DBOS.applicationVersion}-${props.connectionId}`,
    };
    if (props.delayMs > 0) {
      enqueueOptions.delaySeconds = props.delayMs / 1000;
    }
    const start = () =>
      DBOS.startWorkflow(connection, {
        queueName,
        enqueueOptions,
        duplicationPolicy: 'return-existing',
        timeoutMS: this.readTimeoutMs,
      })(props.connectionId);

    const holder = await start();
    const status = await holder.getStatus();
    if (status !== null && (await GithubReconcileWorkflows.isStuck(status))) {
      await DBOS.cancelWorkflow(holder.workflowID);
      await start();
    }
  }

  /**
   * The deduplication ID carries the running version, so a holder is always on this version. A
   * queued holder is left alone however long it has waited, because DBOS starts queued work in the order it
   * was created and cancelling it would put its replacement at the back. A running holder is
   * stuck once it has run longer than the read timeout allows for.
   */
  private static async isStuck(status: WorkflowStatus): Promise<boolean> {
    const unfinished = ['ENQUEUED', 'DELAYED', 'PENDING'].includes(
      status.status,
    );
    if (!unfinished) {
      return false;
    }
    const startedAt = status.dequeuedAt ?? status.createdAt;
    return (
      status.status === 'PENDING' &&
      (await DBOS.now()) - startedAt > maxRunningHolderMs
    );
  }

  private static logStale(props: {
    connection: StaleConnection;
    now: number;
  }): void {
    const minutes = Math.round(
      (props.now - new Date(props.connection.lastSyncedAt).getTime()) / 60_000,
    );
    DBOS.logger.warn(
      `GitHub connection ${props.connection.connectionId} has not synced for ${minutes} minutes`,
    );
  }

  private static log(props: {
    connectionId: string;
    outcome: SyncOutcome;
  }): void {
    if (props.outcome.status === 'failed') {
      DBOS.logger.warn(
        `GitHub reconcile of connection ${props.connectionId} failed: ${props.outcome.error}`,
      );
    }
  }
}
