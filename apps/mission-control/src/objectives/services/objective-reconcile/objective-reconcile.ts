import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  ProjectsTokenRejectedError,
  type TaskTracker,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
  type TrackerSnapshot,
  type TrackerQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubProjectFollowReader } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import type {
  OrphanedOverlay,
  RestoredOverlay,
} from '#src/objectives/contracts/objective-orphans.ts';
import {
  ObjectiveConnectionUnreadableError,
  ObjectiveInstallationSuspendedError,
  ObjectiveProjectsTokenUnreadableError,
} from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;
const maxConnectionsPerPerson = 20;

const statusSchema = z.object({ status: z.int() });

/** A provider's task tracker, offered by its integration. */
export interface ProviderTracker {
  provider: string;
  tracker: TaskTracker;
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
 * Keeps the stored objectives in step with each owned connection's tracker: reads it through
 * its provider's task tracker and replaces what the last read stored. A personal account's
 * tracker is read with the Projects token its owner added. A connection that follows
 * Projects reads exactly those, and one that follows none reads its most recently updated. A failed read is
 * recorded on the connection and keeps the previous rows, so home shows them as stale
 * instead of empty. Dash's overlays are never part of a read.
 */
export class TrackedObjectiveReconcile implements ObjectiveReconcile {
  private readonly trackers: readonly ProviderTracker[];
  private readonly reader: ObjectiveRecordReader;
  private readonly writer: ObjectiveRecordWriter;
  private readonly attention: ObjectiveAttention;
  private readonly projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
  private readonly projectFollows: GithubProjectFollowReader | null;

  constructor(props: {
    trackers: readonly ProviderTracker[];
    reader: ObjectiveRecordReader;
    writer: ObjectiveRecordWriter;
    attention: ObjectiveAttention;
    /** Opens a personal account's Projects token. Null when tokens are off, so a personal account can't be read. */
    projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
    /** The Projects followed on each connection. Null reads every connection's most recently updated Projects. */
    projectFollows: GithubProjectFollowReader | null;
  }) {
    this.trackers = props.trackers;
    this.reader = props.reader;
    this.writer = props.writer;
    this.attention = props.attention;
    this.projectsTokens = props.projectsTokens;
    this.projectFollows = props.projectFollows;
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
    if (
      target.rateLimitedUntil !== null &&
      target.rateLimitedUntil > attemptedAt
    ) {
      return { status: 'skipped' };
    }

    try {
      const snapshot = await this.readTracker({ target, tracker });
      const { applied, orphaned, restored } = await this.writer.replace({
        connectionId: target.connectionId,
        records: TrackerRecords.from(snapshot),
        truncated: snapshot.truncated,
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
        error:
          thrown instanceof Error
            ? thrown
            : new Error('A non-error was thrown'),
        attemptedAt,
      });
    }
  }

  /** Reads the connection's tracker, refusing a suspended or unreadable connection. A personal account is read with its owner's Projects token. */
  private async readTracker(props: {
    target: ObjectiveSyncTarget;
    tracker: TaskTracker;
  }): Promise<TrackerSnapshot> {
    const { target, tracker } = props;
    if (target.suspended) {
      throw new ObjectiveInstallationSuspendedError();
    }
    if (target.installationId === null || target.connectedBy === null) {
      throw new ObjectiveConnectionUnreadableError({
        connectionId: target.connectionId,
      });
    }
    const query: TrackerQuery = {
      installationId: target.installationId,
      account: target.account,
    };
    const projectsToken = await this.projectsTokenOf(target);
    if (projectsToken !== null) {
      query.projectsToken = projectsToken;
    }
    const projectIds = await this.projectFollows?.idsOf(target);
    if (projectIds !== undefined && projectIds.length > 0) {
      query.projectIds = projectIds;
    }
    return tracker.read(query);
  }

  /** Notes why a read failed, with the reset time when the provider's budget is spent. */
  private async recordFailed(props: {
    connectionId: string;
    error: Error;
    attemptedAt: Date;
  }): Promise<ObjectiveSyncOutcome> {
    const { error } = props;
    const failure = {
      connectionId: props.connectionId,
      error: TrackedObjectiveReconcile.describe(error),
      attemptedAt: props.attemptedAt,
    };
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
      await this.writer.recordFailure({
        connectionId: props.connectionId,
        error: TrackedObjectiveReconcile.describe(error),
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

  /** Null for an organisation, which the app reads alone, and for a personal account the tracker then refuses. Throws when a stored token no longer opens. */
  private async projectsTokenOf(target: {
    connectionId: string;
    account: { kind: string };
  }): Promise<string | null> {
    if (target.account.kind !== 'user' || this.projectsTokens === null) {
      return null;
    }
    const token = await this.projectsTokens.open({
      connectionId: target.connectionId,
    });
    if (token === null) {
      throw new ObjectiveProjectsTokenUnreadableError({
        connectionId: target.connectionId,
      });
    }
    return token;
  }

  private providers(): string[] {
    return this.trackers.map(({ provider }) => provider);
  }

  /** What home shows. Only Dash's own messages pass through; a provider's error could carry request details. The wording of the token messages assumes the GitHub tracker, the only one that raises them. */
  private static describe(error: Error): string {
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
    const status = statusSchema.safeParse(error);
    return status.success
      ? `The tracker answered ${status.data.status}. Dash tries again at the next sync.`
      : 'Reading the tracker failed. Dash tries again at the next sync.';
  }

  private static providerName(provider: string): string {
    return provider === 'github' ? 'GitHub' : provider;
  }
}
