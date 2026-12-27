import type { TrackerSnapshot } from '@dash/integrations-core';
import { DistinctObjectives } from '#src/objectives/definitions/distinct-objectives/distinct-objectives.ts';
import type {
  DependencyRecord,
  DetailRecord,
  ObjectiveRecords,
  ObjectiveSyncTarget,
} from '#src/objectives/contracts/objective-records.ts';
import type {
  Overlay,
  OverlayChanges,
} from '#src/objectives/contracts/objectives.ts';
import type { ObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type {
  ConnectionObjectives,
  ConnectionPlacements,
  ObjectiveRecordReader,
  StoredObjectiveRecords,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type {
  ObjectiveRecordWriter,
  ObjectiveReplacement,
  ObjectiveRestage,
} from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type {
  ObjectiveSyncState,
  ObjectiveSyncStateReader,
} from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

interface StoredSync {
  lastSyncedAt: Date | null;
  lastAttemptedAt: Date;
  lastError: string | null;
  truncated: boolean | null;
  droppedKeys: string[];
  rateLimitedUntil: Date | null;
  records: ObjectiveRecords;
}

/** The connections Dash can read, which the tests add, and their objective rows in memory, replaced whole on each read the way the tables are upserted and pruned. */
export class InMemoryObjectiveRecords
  implements
    ObjectiveRecordReader,
    ObjectiveRecordWriter,
    ObjectiveDependencyReader,
    ObjectiveSyncStateReader
{
  readonly targets: ObjectiveSyncTarget[] = [];
  readonly syncs = new Map<string, StoredSync>();
  /** The Jira site of each connection that reads one. */
  private readonly sites = new Map<string, string>();

  add(target: ObjectiveSyncTarget, props: { site?: string } = {}): this {
    this.targets.push(target);
    if (props.site !== undefined) {
      this.sites.set(target.connectionId, props.site);
    }
    return this;
  }

  async syncTargets(props: {
    providers: readonly string[];
    connectionId?: string;
    installationId?: string;
    workspaceId?: string;
    site?: string;
    limit: number;
  }): Promise<ObjectiveSyncTarget[]> {
    const attempted = (target: ObjectiveSyncTarget) =>
      this.syncs.get(target.connectionId)?.lastAttemptedAt.getTime() ?? -1;
    return this.targets
      .filter(
        (target) =>
          props.providers.includes(target.provider) &&
          (props.connectionId === undefined ||
            target.connectionId === props.connectionId) &&
          (props.installationId === undefined ||
            target.installationId === props.installationId) &&
          (props.workspaceId === undefined ||
            target.workspaceId === props.workspaceId) &&
          (props.site === undefined ||
            this.sites.get(target.connectionId)?.toLowerCase() ===
              props.site.toLowerCase()),
      )
      .toSorted((left, right) => attempted(left) - attempted(right))
      .slice(0, props.limit)
      .map((target) => {
        const sync = this.syncs.get(target.connectionId);
        return {
          ...target,
          lastAttemptedAt: sync?.lastAttemptedAt ?? null,
          rateLimitedUntil: sync?.rateLimitedUntil ?? null,
        };
      });
  }

  async stateOf(props: {
    connectionId: string;
  }): Promise<ObjectiveSyncState | null> {
    const target = this.targets.find(
      ({ connectionId }) => connectionId === props.connectionId,
    );
    if (target === undefined) {
      return null;
    }
    const sync = this.syncs.get(props.connectionId);
    return {
      provider: target.provider,
      workspaceId: target.workspaceId,
      lastError: sync?.lastError ?? null,
      rateLimitedUntil: sync?.rateLimitedUntil ?? null,
    };
  }

  async recordsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionObjectives[]> {
    return DistinctObjectives.of(
      this.read(props.workspaceId).map(({ target, sync }) => ({
        connectionId: target.connectionId,
        provider: target.provider,
        accountLogin: target.account.login,
        site: this.sites.get(target.connectionId) ?? null,
        lastSyncedAt: sync.lastSyncedAt?.toISOString() ?? null,
        lastAttemptedAt: sync.lastAttemptedAt.toISOString(),
        lastError: sync.lastError,
        truncated: sync.truncated,
        droppedKeys: sync.droppedKeys,
        records: InMemoryObjectiveRecords.asRead(sync.records),
      })),
    );
  }

  async placementsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionPlacements[]> {
    return (await this.recordsFor(props)).map(
      ({ connectionId, provider, site, lastError, records }) => ({
        connectionId,
        provider,
        site,
        lastError,
        records: {
          initiatives: records.initiatives,
          epics: records.epics,
          placements: records.placements,
        },
      }),
    );
  }

  async edgesFor(props: { connectionId: string }): Promise<DependencyRecord[]> {
    return this.syncs.get(props.connectionId)?.records.dependencies ?? [];
  }

  async detailFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<DetailRecord | null> {
    for (const { sync } of this.read(props.workspaceId)) {
      const found = sync.records.details.find(
        ({ nodeId }) => nodeId === props.nodeId,
      );
      if (found !== undefined) {
        return found;
      }
    }
    return null;
  }

  async replace(props: {
    connectionId: string;
    records: ObjectiveRecords;
    restage?: ObjectiveRestage;
    truncated: boolean;
    droppedKeys: readonly string[];
    syncedAt: Date;
  }): Promise<ObjectiveReplacement> {
    const stored = this.syncs.get(props.connectionId);
    if (
      stored?.lastSyncedAt !== null &&
      stored?.lastSyncedAt !== undefined &&
      stored.lastSyncedAt > props.syncedAt
    ) {
      return { applied: false };
    }
    this.syncs.set(props.connectionId, {
      lastSyncedAt: props.syncedAt,
      lastAttemptedAt: props.syncedAt,
      lastError: null,
      truncated: props.truncated,
      droppedKeys: [...props.droppedKeys],
      rateLimitedUntil: null,
      records:
        (await props.restage?.({ records: props.records })) ?? props.records,
    });
    return { applied: true };
  }

  async recordFailure(props: {
    connectionId: string;
    error: string;
    attemptedAt: Date;
    rateLimitedUntil?: Date;
  }): Promise<void> {
    const stored = this.syncs.get(props.connectionId);
    this.syncs.set(props.connectionId, {
      lastSyncedAt: stored?.lastSyncedAt ?? null,
      lastAttemptedAt: props.attemptedAt,
      lastError: props.error,
      truncated: stored?.truncated ?? null,
      droppedKeys: stored?.droppedKeys ?? [],
      rateLimitedUntil: props.rateLimitedUntil ?? null,
      records: stored?.records ?? InMemoryObjectiveRecords.empty(),
    });
  }

  /** The workspace's read connections in the order their copies win: those whose last read worked, then by account. */
  private read(workspaceId: string) {
    return this.targets
      .flatMap((target) => {
        const sync = this.syncs.get(target.connectionId);
        return target.workspaceId !== workspaceId || sync === undefined
          ? []
          : [{ target, sync }];
      })
      .toSorted(
        (left, right) =>
          Number(left.sync.lastError !== null) -
            Number(right.sync.lastError !== null) ||
          left.target.account.login.localeCompare(right.target.account.login),
      );
  }

  /** The records as `recordsFor` hands them back. */
  static asRead(records: ObjectiveRecords): StoredObjectiveRecords {
    const { details, dependencies: _dependencies, ...stored } = records;
    return {
      ...stored,
      sandboxMarks: details.flatMap(({ nodeId, sandbox }) =>
        sandbox === null ? [] : [{ nodeId, sandbox }],
      ),
    };
  }

  /** A read of `snapshot` as `recordsFor` hands it back. */
  static readOf(snapshot: TrackerSnapshot): StoredObjectiveRecords {
    return InMemoryObjectiveRecords.asRead(TrackerRecords.from(snapshot));
  }

  static empty(): ObjectiveRecords {
    return {
      initiatives: [],
      epics: [],
      placements: [],
      tickets: [],
      dependencies: [],
      activity: [],
      details: [],
    };
  }
}

/** Overlays in memory, keyed like the table on workspace and tracker node id. */
export class InMemoryObjectiveOverlays implements ObjectiveOverlayRepository {
  readonly stored = new Map<string, Overlay>();

  async listFor(props: { workspaceId: string }): Promise<Map<string, Overlay>> {
    return new Map(
      [...this.stored]
        .filter(([key]) => key.startsWith(`${props.workspaceId}/`))
        .map(([, overlay]) => [overlay.id, overlay]),
    );
  }

  async save(props: {
    workspaceId: string;
    userId: string;
    id: string;
    changes: OverlayChanges;
  }): Promise<Overlay> {
    const key = `${props.workspaceId}/${props.id}`;
    const current = this.stored.get(key);
    const { changes } = props;
    const overlay: Overlay = {
      id: props.id,
      parked: changes.parked ?? current?.parked ?? false,
      manualProgress:
        changes.manualProgress === undefined
          ? (current?.manualProgress ?? null)
          : changes.manualProgress,
      priority:
        changes.priority === undefined
          ? (current?.priority ?? null)
          : changes.priority,
      dueDate:
        changes.dueDate === undefined
          ? (current?.dueDate ?? null)
          : changes.dueDate,
    };
    this.stored.set(key, overlay);
    return overlay;
  }
}
