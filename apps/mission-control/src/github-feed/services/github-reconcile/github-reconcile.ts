import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  GuestTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { ConnectionKind } from '#src/github-feed/contracts/github-records.ts';
import type {
  GithubSnapshot,
  GithubSource,
  GithubSyncTarget,
} from '#src/github-feed/contracts/github-source.ts';
import {
  ConnectionNotReadableError,
  ConnectorUnknownError,
  GuestTokenUnreadableError,
  InstallationSuspendedError,
  ViewerNotLinkedError,
} from '#src/github-feed/errors.ts';
import type { MajorBreakWatch } from '#src/github-feed/services/major-break-watch/major-break-watch.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import type { GithubRecordWriter } from '#src/github-feed/repositories/github-records/github-record-writer.ts';
import { RedactingErrorDescriber } from '#src/github-feed/services/github-reconcile/redacting-error-describer.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;
const maxConnectionsPerPerson = 20;

/** Three schedule intervals: a connection not read successfully for this long has missed several scheduled reads, which only happens when something keeps them from running or succeeding. */
const staleAfterMs = 3 * 15 * 60_000;

const statusSchema = z.object({ status: z.int() });

export type SyncOutcome =
  | { status: 'synced'; connectedBy: string | null; workspaceId: string }
  | { status: 'skipped' | 'stale' }
  | { status: 'failed'; error: string };

export const sourcedGithubReconcilePropsSchema = z.object({
  sources: z.custom<readonly GithubSource[]>(Array.isArray),
  reader: z.custom<GithubRecordReader>(),
  writer: z.custom<GithubRecordWriter>(),
  majorBreaks: z
    .custom<MajorBreakWatch>()
    .describe('Settles the person’s major breaks after each stored read.'),
});

export type SourcedGithubReconcileProps = z.input<
  typeof sourcedGithubReconcilePropsSchema
>;

export interface StaleConnection {
  connectionId: string;
  lastSyncedAt: Date;
}

export interface GithubReconcile {
  /** Connections last read successfully more than three schedule intervals ago, oldest first, up to the most one run reads. A suspended connection can't be read, so it is not listed. */
  staleConnections(): Promise<StaleConnection[]>;
  /** The connections to read next, least recently tried first, of `kinds` or of every kind that has a source. */
  dueConnectionIds(props?: {
    kinds?: readonly ConnectionKind[];
  }): Promise<string[]>;
  /** The connections `userId` made, of `kinds` or of every kind that has a source. */
  connectionIdsOf(props: {
    userId: string;
    kinds?: readonly ConnectionKind[];
  }): Promise<string[]>;
  /** The node ids of the open pull requests the connection's last stored read found its viewer asked to review, directly or through a team. */
  reviewRequestedPullRequestIds(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]>;
  /** Reads the connection unless it is paused until GitHub's budget is back, in which case the outcome is `skipped` and GitHub is not called. */
  syncConnection(props: { connectionId: string }): Promise<SyncOutcome>;
}

/**
 * Keeps stored GitHub rows in step with GitHub: reads each connection through the source
 * for its kind and replaces what the last read stored. A failed read is recorded on the
 * connection and keeps the previous rows, so the feed shows them as stale instead of empty.
 */
export class SourcedGithubReconcile implements GithubReconcile {
  private readonly sources: readonly GithubSource[];
  private readonly reader: GithubRecordReader;
  private readonly writer: GithubRecordWriter;
  private readonly majorBreaks: MajorBreakWatch;
  private readonly errorDescriber = new RedactingErrorDescriber();

  constructor(props: SourcedGithubReconcileProps) {
    const parsed = sourcedGithubReconcilePropsSchema.parse(props);
    this.sources = parsed.sources;
    this.reader = parsed.reader;
    this.writer = parsed.writer;
    this.majorBreaks = parsed.majorBreaks;
  }

  async staleConnections(): Promise<StaleConnection[]> {
    return this.reader.staleSyncs({
      before: new Date(Date.now() - staleAfterMs),
      kinds: this.kinds(),
      limit: maxConnectionsPerRun,
    });
  }

  async dueConnectionIds(
    props: { kinds?: readonly ConnectionKind[] } = {},
  ): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      kinds: this.kinds(props.kinds),
      limit: maxConnectionsPerRun,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async connectionIdsOf(props: {
    userId: string;
    kinds?: readonly ConnectionKind[];
  }): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      connectedBy: props.userId,
      kinds: this.kinds(props.kinds),
      limit: maxConnectionsPerPerson,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async reviewRequestedPullRequestIds(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<string[]> {
    return this.reader.reviewRequestedPullRequestIds(props);
  }

  async syncConnection(props: { connectionId: string }): Promise<SyncOutcome> {
    const [target] = await this.reader.syncTargets({
      connectionId: props.connectionId,
      kinds: this.kinds(),
      limit: 1,
    });
    const source = this.sources.find(({ kind }) => kind === target?.kind);
    if (target === undefined || source === undefined) {
      return { status: 'skipped' };
    }

    const attemptedAt = new Date();
    if (
      target.rateLimitedUntil !== null &&
      target.rateLimitedUntil > attemptedAt
    ) {
      return { status: 'skipped' };
    }

    try {
      if (target.suspended) {
        throw new InstallationSuspendedError();
      }
      const snapshot = await source.read(target);
      const { applied } = await this.writer.replace({
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
        viewerLogin: snapshot.viewerLogin,
        records: snapshot.records,
        releaseReads: snapshot.releaseReads,
        truncated: snapshot.truncated,
        defaultBranchNotice: snapshot.defaultBranchNotice,
        syncedAt: attemptedAt,
      });
      await this.afterStoredRead({ target, snapshot, attemptedAt, applied });
      return applied
        ? {
            status: 'synced',
            connectedBy: target.connectedBy,
            workspaceId: target.workspaceId,
          }
        : { status: 'stale' };
    } catch (thrown) {
      const error =
        thrown instanceof Error ? thrown : new Error('A non-error was thrown');
      const failure = {
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
        error: SourcedGithubReconcile.describe(error),
        attemptedAt,
      };
      await this.writer.recordFailure(
        error instanceof TrackerRateLimitedError
          ? { ...failure, rateLimitedUntil: error.resetAt }
          : failure,
      );
      return { status: 'failed', error: this.errorDescriber.describe(error) };
    }
  }

  private async afterStoredRead(props: {
    target: GithubSyncTarget;
    snapshot: GithubSnapshot;
    attemptedAt: Date;
    applied: boolean;
  }): Promise<void> {
    const { target, snapshot } = props;
    if (props.applied && target.connectedBy !== null) {
      await this.settleMajorBreaks({
        userId: target.connectedBy,
        connectionId: target.connectionId,
        workspaceId: target.workspaceId,
        snapshot,
      });
    }
    await this.pauseAfterSpentBudget({
      workspaceId: target.workspaceId,
      connectionId: target.connectionId,
      snapshot,
      attemptedAt: props.attemptedAt,
    });
  }

  /**
   * Raises and clears the person's major breaks from what the read found. The read stays
   * successful when this fails: every later read works out the same breaks again from what
   * it finds, so the error is logged and the next read sets them right.
   */
  private async settleMajorBreaks(props: {
    userId: string;
    connectionId: string;
    workspaceId: string;
    snapshot: GithubSnapshot;
  }): Promise<void> {
    try {
      await this.majorBreaks.settle({
        userId: props.userId,
        connectionId: props.connectionId,
        workspaceId: props.workspaceId,
        records: props.snapshot.records,
        passedWorkflows: props.snapshot.passedWorkflows,
      });
    } catch (thrown) {
      DBOS.logger.error(
        `Settling major breaks of connection ${props.connectionId} failed: ${
          thrown instanceof Error ? thrown.message : 'non-error thrown'
        }`,
      );
    }
  }

  /**
   * Logs what a read cost, and when it left GitHub's budget nearly spent records the same
   * rate-limit message a refused read would, so no read of the connection starts before the
   * budget is back. The rows the read stored stay.
   */
  private async pauseAfterSpentBudget(props: {
    workspaceId: string;
    connectionId: string;
    snapshot: GithubSnapshot;
    attemptedAt: Date;
  }): Promise<void> {
    const { snapshot } = props;
    if (snapshot.cost !== undefined) {
      DBOS.logger.debug(
        `GitHub feed read of connection ${props.connectionId} cost ${String(snapshot.cost.points)} points, ${String(snapshot.cost.remaining)} left until ${snapshot.cost.resetAt}`,
      );
    }
    if (snapshot.readAgainAfter !== undefined) {
      const error = new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date(snapshot.readAgainAfter),
      });
      await this.writer.recordFailure({
        workspaceId: props.workspaceId,
        connectionId: props.connectionId,
        error: SourcedGithubReconcile.describe(error),
        attemptedAt: props.attemptedAt,
        rateLimitedUntil: error.resetAt,
      });
    }
  }

  /** The kinds that have a source, narrowed to `wanted` when it is given. */
  private kinds(wanted?: readonly ConnectionKind[]): ConnectionKind[] {
    return this.sources
      .map(({ kind }) => kind)
      .filter((kind) => wanted === undefined || wanted.includes(kind));
  }

  /** What the feed shows. Only Dash's own messages pass through; a provider's error could carry request details. */
  private static describe(error: Error): string {
    if (
      error instanceof ViewerNotLinkedError ||
      error instanceof InstallationSuspendedError
    ) {
      return error.message;
    }
    if (error instanceof TrackerRateLimitedError) {
      return `GitHub’s rate limit for this connection is used up; Dash reads again after ${error.resetAt.toISOString().slice(11, 16)} UTC.`;
    }
    if (error instanceof GuestTokenRejectedError) {
      return 'GitHub no longer accepts your token for this organization. Add a new one in Settings › GitHub.';
    }
    if (error instanceof GuestTokenUnreadableError) {
      return 'Dash can no longer read your token for this organization. Remove it and add it again in Settings › GitHub.';
    }
    if (
      error instanceof ConnectionNotReadableError ||
      error instanceof ConnectorUnknownError
    ) {
      return 'This connection can’t be read until it is reconnected.';
    }
    const status = statusSchema.safeParse(error);
    return status.success
      ? `GitHub answered ${status.data.status}. Dash tries again at the next sync.`
      : 'Reading GitHub failed. Dash tries again at the next sync.';
  }
}
