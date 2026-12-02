import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  ProjectsTokenRejectedError,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
  type TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import type {
  OrphanedOverlay,
  RestoredOverlay,
} from '#src/objectives/contracts/objective-orphans.ts';
import {
  ObjectiveConnectionUnreadableError,
  ObjectiveInstallationSuspendedError,
  ObjectiveJiraCredentialsUnreadableError,
  ObjectiveProjectsTokenUnreadableError,
} from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { ConnectionTracker } from '#src/objectives/services/connection-tracker/connection-tracker.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import type { StatusStageOverrides } from '#src/objectives/services/status-stage-overrides/status-stage-overrides.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;
const maxConnectionsPerPerson = 20;

const statusSchema = z.object({ status: z.int() });

/** How a provider's connections are read for objectives. */
export interface ProviderTracker {
  provider: string;
  tracker: ConnectionTracker;
}

export type ObjectiveSyncOutcome =
  | { status: 'synced' | 'skipped' | 'stale' }
  | { status: 'failed'; error: string };

export interface ObjectiveReconcile {
  dueConnectionIds(): Promise<string[]>;
  connectionIdsOf(props: { userId: string }): Promise<string[]>;
  /** The owned connection of the provider's installation, or null when Dash reads no tracker for it. */
  connectionIdOf(props: {
    provider: string;
    installationId: string;
  }): Promise<string | null>;
  /** When Dash last started reading the connection, whether it worked or not; null when it never has. A read that was skipped for a spent budget doesn't count. */
  lastAttemptedAt(props: { connectionId: string }): Promise<Date | null>;
  /** Reads the connection unless it is paused until the provider's budget is back, in which case the outcome is `skipped`. */
  syncConnection(props: {
    connectionId: string;
  }): Promise<ObjectiveSyncOutcome>;
}

/**
 * Keeps the stored objectives in step with each connection's tracker: reads it through its
 * provider's connection tracker and replaces what the last read stored. A failed read is
 * recorded on the connection and keeps the previous rows, so home shows them as stale
 * instead of empty. A rate limit pauses the connection for every read made with its
 * credential, not just this one. Dash's overlays are never part of a read.
 */
export class TrackedObjectiveReconcile implements ObjectiveReconcile {
  private readonly trackers: readonly ProviderTracker[];
  private readonly reader: ObjectiveRecordReader;
  private readonly writer: ObjectiveRecordWriter;
  private readonly attention: ObjectiveAttention;
  private readonly pauses: RateLimitPauseRepository;
  private readonly statusStageOverrides: StatusStageOverrides;

  constructor(props: {
    trackers: readonly ProviderTracker[];
    reader: ObjectiveRecordReader;
    writer: ObjectiveRecordWriter;
    attention: ObjectiveAttention;
    /** The pause a rate limit puts on a connection, shared with the other reads made with its credential. */
    pauses: RateLimitPauseRepository;
    /** Moves the statuses their owner mapped to the stage they chose before a read is stored. */
    statusStageOverrides: StatusStageOverrides;
  }) {
    this.trackers = props.trackers;
    this.reader = props.reader;
    this.writer = props.writer;
    this.attention = props.attention;
    this.pauses = props.pauses;
    this.statusStageOverrides = props.statusStageOverrides;
  }

  async dueConnectionIds(): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      providers: this.providers(),
      limit: maxConnectionsPerRun,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async connectionIdsOf(props: { userId: string }): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      providers: this.providers(),
      connectedBy: props.userId,
      limit: maxConnectionsPerPerson,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async connectionIdOf(props: {
    provider: string;
    installationId: string;
  }): Promise<string | null> {
    const [target] = await this.reader.syncTargets({
      providers: this.providers().filter(
        (provider) => provider === props.provider,
      ),
      installationId: props.installationId,
      limit: 1,
    });
    return target?.connectionId ?? null;
  }

  async lastAttemptedAt(props: { connectionId: string }): Promise<Date | null> {
    const [target] = await this.reader.syncTargets({
      providers: this.providers(),
      connectionId: props.connectionId,
      limit: 1,
    });
    return target?.lastAttemptedAt ?? null;
  }

  async syncConnection(props: {
    connectionId: string;
  }): Promise<ObjectiveSyncOutcome> {
    const [target] = await this.reader.syncTargets({
      providers: this.providers(),
      connectionId: props.connectionId,
      limit: 1,
    });
    const tracker = this.trackers.find(
      ({ provider }) => provider === target?.provider,
    )?.tracker;
    if (target === undefined || tracker === undefined) {
      return { status: 'skipped' };
    }

    const attemptedAt = new Date();
    if (await this.isPaused({ target, now: attemptedAt })) {
      return { status: 'skipped' };
    }

    try {
      const snapshot = await tracker.read(target);
      const { applied, orphaned, restored } = await this.writer.replace({
        connectionId: target.connectionId,
        records: TrackerRecords.from(snapshot),
        restage: ({ records, transaction }) =>
          this.statusStageOverrides.apply({
            connectionId: target.connectionId,
            provider: target.provider,
            records,
            transaction,
          }),
        truncated: snapshot.truncated,
        droppedKeys: snapshot.droppedKeys ?? [],
        syncedAt: attemptedAt,
      });
      await this.notify({ orphaned, restored });
      await this.pauseAfterSpentBudget({
        provider: target.provider,
        connectionId: target.connectionId,
        snapshot,
        attemptedAt,
      });
      return { status: applied ? 'synced' : 'stale' };
    } catch (thrown) {
      return this.recordFailed({
        connectionId: target.connectionId,
        provider: target.provider,
        error:
          thrown instanceof Error
            ? thrown
            : new Error('A non-error was thrown'),
        attemptedAt,
      });
    }
  }

  /** Whether the connection's own pause or the one shared with its other reads is still running. */
  private async isPaused(props: {
    target: ObjectiveSyncTarget;
    now: Date;
  }): Promise<boolean> {
    const { target, now } = props;
    if (target.rateLimitedUntil !== null && target.rateLimitedUntil > now) {
      return true;
    }
    const sharedUntil = await this.pauses.pausedUntil({
      connectionId: target.connectionId,
    });
    return sharedUntil !== null && sharedUntil > now;
  }

  /** Notes why a read failed, with the reset time when the provider's budget is spent. */
  private async recordFailed(props: {
    connectionId: string;
    provider: string;
    error: Error;
    attemptedAt: Date;
  }): Promise<ObjectiveSyncOutcome> {
    const { error } = props;
    const failure = {
      connectionId: props.connectionId,
      error: TrackedObjectiveReconcile.describe(error, props.provider),
      attemptedAt: props.attemptedAt,
    };
    if (error instanceof TrackerRateLimitedError) {
      await this.pauses.pause({
        connectionId: props.connectionId,
        until: error.resetAt,
      });
    }
    await this.writer.recordFailure(
      error instanceof TrackerRateLimitedError
        ? { ...failure, rateLimitedUntil: error.resetAt }
        : failure,
    );
    return { status: 'failed', error: `${error.name}: ${error.message}` };
  }

  /**
   * Logs what a read cost, and when it left the provider's budget nearly spent records the same
   * rate-limit message a refused read would, so no read of the connection starts before the
   * budget is back. The records the read stored stay.
   */
  private async pauseAfterSpentBudget(props: {
    provider: string;
    connectionId: string;
    snapshot: TrackerSnapshot;
    attemptedAt: Date;
  }): Promise<void> {
    const { snapshot } = props;
    if (snapshot.cost !== undefined) {
      DBOS.logger.debug(
        `Objective read of connection ${props.connectionId} cost ${String(snapshot.cost.points)} points, ${String(snapshot.cost.remaining)} left until ${snapshot.cost.resetAt}`,
      );
    }
    if (snapshot.readAgainAfter !== undefined) {
      const error = new TrackerRateLimitedError({
        provider: props.provider,
        resetAt: new Date(snapshot.readAgainAfter),
      });
      await this.pauses.pause({
        connectionId: props.connectionId,
        until: error.resetAt,
      });
      await this.writer.recordFailure({
        connectionId: props.connectionId,
        error: TrackedObjectiveReconcile.describe(error, props.provider),
        attemptedAt: props.attemptedAt,
        rateLimitedUntil: error.resetAt,
      });
    }
  }

  /**
   * Raises and clears attention after a committed replace. A failure here is logged and is not
   * a failed read. A failed raise is recovered by the daily orphan sweep, which raises every
   * open orphan again. A failed clear is not: the restored orphan's row is already deleted and
   * nothing retries it, so its Needs you item can stay open until a person dismisses it.
   */
  private async notify(props: {
    orphaned: OrphanedOverlay[];
    restored: RestoredOverlay[];
  }): Promise<void> {
    for (const orphan of props.orphaned) {
      try {
        await this.attention.raise(orphan);
      } catch (error) {
        DBOS.logger.warn(
          `Could not raise Needs you for orphaned objective ${orphan.nodeId}; the next orphan sweep tries again: ${String(error)}`,
        );
      }
    }
    for (const { userId, nodeId } of props.restored) {
      try {
        await this.attention.clear({ userId, nodeId });
      } catch (error) {
        DBOS.logger.warn(
          `Could not clear Needs you for restored objective ${nodeId}; nothing retries it: ${String(error)}`,
        );
      }
    }
  }

  private providers(): string[] {
    return this.trackers.map(({ provider }) => provider);
  }

  /** What home shows. Only Dash's own messages pass through; a provider's error could carry request details. The wording of the token messages assumes the GitHub tracker, the only one that raises them. */
  private static describe(error: Error, provider: string): string {
    if (error instanceof ObjectiveInstallationSuspendedError) {
      return error.message;
    }
    if (error instanceof ObjectiveConnectionUnreadableError) {
      return 'This connection can’t be read until it is reconnected.';
    }
    if (error instanceof TrackerAccountUnsupportedError) {
      return 'GitHub doesn’t let apps read a personal account’s Projects. Add a Projects token in Settings › GitHub to read them.';
    }
    if (error instanceof ProjectsTokenRejectedError) {
      return 'Your Projects token was rejected; add a new one in Settings › GitHub';
    }
    if (error instanceof ObjectiveProjectsTokenUnreadableError) {
      return 'Dash can’t read your stored Projects token any more; add a new one in Settings › GitHub';
    }
    if (error instanceof TrackerRateLimitedError) {
      return `${TrackedObjectiveReconcile.providerName(error.provider)}’s rate limit for this connection is used up; Dash reads again after ${error.resetAt.toISOString().slice(11, 16)} UTC.`;
    }
    if (error instanceof ObjectiveJiraCredentialsUnreadableError) {
      return 'Dash can’t read this Jira site’s stored token any more; add the site again in Settings.';
    }
    const status = statusSchema.safeParse(error);
    if (provider === 'jira') {
      return TrackedObjectiveReconcile.describeJira(
        status.success ? status.data.status : null,
      );
    }
    return status.success
      ? `The tracker answered ${status.data.status}. Dash tries again at the next sync.`
      : 'Reading the tracker failed. Dash tries again at the next sync.';
  }

  /** What home shows for a Jira site's failed read, given the status Jira answered with when it answered. */
  private static describeJira(status: number | null): string {
    if (status === 401 || status === 403) {
      return 'Jira refused the stored credentials; add the site again in Settings.';
    }
    return status === null
      ? 'Reading Jira failed. Dash tries again at the next sync.'
      : `Jira answered ${String(status)}. Dash tries again at the next sync.`;
  }

  private static providerName(provider: string): string {
    if (provider === 'github') {
      return 'GitHub';
    }
    return provider === 'jira' ? 'Jira' : provider;
  }
}
