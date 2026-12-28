import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  TrackerRateLimitedError,
  type TrackerSnapshot,
} from '@dash/integrations-core';

import type { RateLimitPauseRepository } from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import { SyncFailureMessage } from '#src/objectives/definitions/sync-failure-message/sync-failure-message.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type {
  ObjectiveRecordWriter,
  ObjectiveRestage,
} from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { ConnectionTracker } from '#src/objectives/services/connection-tracker/connection-tracker.ts';
import type { TicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import type { MappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

/** The most connections one scheduled run reads. The least recently tried go first, so all of them take turns. */
const maxConnectionsPerRun = 50;
const maxConnectionsPerWorkspace = 20;
/** Far more than the people of one workspace who add one Jira site, so none is left out. */
const maxConnectionsPerJiraSite = 1000;

/** How a provider's connections are read for objectives. */
export interface ProviderTracker {
  provider: string;
  tracker: ConnectionTracker;
}

export type ObjectiveSyncOutcome =
  | { status: 'skipped' }
  | { status: 'synced' | 'stale'; workspaceId: string }
  | { status: 'failed'; error: string; workspaceId: string };

export interface JiraSiteScope {
  site: string;
  workspaceId: string;
}

export interface ObjectiveReconcile {
  dueConnectionIds(): Promise<string[]>;
  connectionIdsOf(props: { workspaceId: string }): Promise<string[]>;
  /** Every connection of the workspace that reads objectives from the Jira site. */
  connectionIdsOfJiraSite(props: JiraSiteScope): Promise<string[]>;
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
  private readonly pauses: RateLimitPauseRepository;
  private readonly ticketPriorities: TicketPriorityMapping;
  private readonly stages: Pick<MappingApplier, 'apply'>;

  constructor(props: {
    trackers: readonly ProviderTracker[];
    reader: ObjectiveRecordReader;
    writer: ObjectiveRecordWriter;
    /** The pause a rate limit puts on a connection, shared with the other reads made with its credential. */
    pauses: RateLimitPauseRepository;
    /** Gives each ticket the priority its owner's mapping makes of the tracker's value. */
    ticketPriorities: TicketPriorityMapping;
    /** Gives each record the stage its organization's or space's mapping says. */
    stages: Pick<MappingApplier, 'apply'>;
  }) {
    this.trackers = props.trackers;
    this.reader = props.reader;
    this.writer = props.writer;
    this.pauses = props.pauses;
    this.ticketPriorities = props.ticketPriorities;
    this.stages = props.stages;
  }

  async dueConnectionIds(): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      providers: this.providers(),
      limit: maxConnectionsPerRun,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async connectionIdsOf(props: { workspaceId: string }): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      providers: this.providers(),
      workspaceId: props.workspaceId,
      limit: maxConnectionsPerWorkspace,
    });
    return targets.map(({ connectionId }) => connectionId);
  }

  async connectionIdsOfJiraSite(props: JiraSiteScope): Promise<string[]> {
    const targets = await this.reader.syncTargets({
      ...props,
      providers: ['jira'],
      limit: maxConnectionsPerJiraSite,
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
      const { applied } = await this.writer.replace({
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
        records: TrackerRecords.from(snapshot),
        restage: this.restaging({ target, snapshot }),
        truncated: snapshot.truncated,
        droppedKeys: snapshot.droppedKeys ?? [],
        syncedAt: attemptedAt,
      });
      await this.pauseAfterSpentBudget({
        workspaceId: target.workspaceId,
        provider: target.provider,
        connectionId: target.connectionId,
        snapshot,
        attemptedAt,
      });
      return {
        status: applied ? 'synced' : 'stale',
        workspaceId: target.workspaceId,
      };
    } catch (thrown) {
      return this.recordFailed({
        connectionId: target.connectionId,
        workspaceId: target.workspaceId,
        provider: target.provider,
        error:
          thrown instanceof Error
            ? thrown
            : new Error('A non-error was thrown'),
        attemptedAt,
      });
    }
  }

  /**
   * Puts the stages the workspace mapped, and the priorities the connection's owner mapped, over
   * what the read found.
   */
  private restaging(props: {
    target: ObjectiveSyncTarget;
    snapshot: TrackerSnapshot;
  }): ObjectiveRestage {
    const { connectionId, provider, workspaceId } = props.target;
    return async ({ records, transaction }) =>
      this.ticketPriorities.apply({
        workspaceId,
        connectionId,
        provider,
        records: await this.stages.apply({
          workspaceId,
          records,
          scopeNames: props.snapshot.scopeNames,
          transaction,
        }),
        tickets: props.snapshot.tickets,
        transaction,
      });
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
    workspaceId: string;
    provider: string;
    error: Error;
    attemptedAt: Date;
  }): Promise<ObjectiveSyncOutcome> {
    const { error } = props;
    const failure = {
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      error: SyncFailureMessage.of({ error, provider: props.provider }),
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
    return {
      status: 'failed',
      error: `${error.name}: ${error.message}`,
      workspaceId: props.workspaceId,
    };
  }

  /**
   * Logs what a read cost, and when it left the provider's budget nearly spent records the same
   * rate-limit message a refused read would, so no read of the connection starts before the
   * budget is back. The records the read stored stay.
   */
  private async pauseAfterSpentBudget(props: {
    workspaceId: string;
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
        workspaceId: props.workspaceId,
        connectionId: props.connectionId,
        error: SyncFailureMessage.of({ error, provider: props.provider }),
        attemptedAt: props.attemptedAt,
        rateLimitedUntil: error.resetAt,
      });
    }
  }

  private providers(): string[] {
    return this.trackers.map(({ provider }) => provider);
  }
}
