import { z } from 'zod';
import type { Objectives } from '#lib/api/objectives-contracts.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';
import { ObjectivesView } from '#lib/objectives/objectives-view.ts';

type Connection = Objectives['connections'][number];

/** One connection's last read as the page words it. */
export interface ConnectionSync {
  id: string;
  name: string;
  /** “Synced 6 minutes ago”, or “Not synced yet” before its first read finishes. */
  synced: string;
  /** What its last read said that needs attention, or null. */
  notice: string | null;
}

/** The connections of one tracker. */
export interface SourceSync {
  provider: string;
  label: string;
  /** “GitHub · synced 6 minutes ago”, by its most recent connection read. */
  summary: string;
  connections: ConnectionSync[];
}

export const objectiveSyncStatusPropsSchema = z.object({
  connections: z.custom<readonly Connection[]>(),
  now: z.date(),
});

export type ObjectiveSyncStatusProps = z.input<
  typeof objectiveSyncStatusPropsSchema
>;

/** When each source's connections last synced, and what their last read reported, grouped by provider in the order the feed lists them. */
export class ObjectiveSyncStatus {
  private readonly connections: readonly Connection[];
  private readonly now: Date;

  constructor(props: ObjectiveSyncStatusProps) {
    const parsed = objectiveSyncStatusPropsSchema.parse(props);
    this.connections = parsed.connections;
    this.now = parsed.now;
  }

  get sources(): SourceSync[] {
    const grouped = new Map<string, Connection[]>();
    for (const connection of this.connections) {
      grouped.set(connection.provider, [
        ...(grouped.get(connection.provider) ?? []),
        connection,
      ]);
    }
    return [...grouped].map(([provider, connections]) => {
      const label = ObjectiveSources.label(provider);
      return {
        provider,
        label,
        summary: `${label} · ${this.latest(connections)}`,
        connections: connections.map((connection) => this.sync(connection)),
      };
    });
  }

  private latest(connections: readonly Connection[]): string {
    const times = connections.flatMap(({ lastSyncedAt }) =>
      lastSyncedAt === null ? [] : [lastSyncedAt],
    );
    if (times.length === 0) return 'not synced yet';
    const newest = times.reduce((a, b) => (a.getTime() >= b.getTime() ? a : b));
    return `synced ${RelativeTime.since(newest, this.now)}`;
  }

  private sync(connection: Connection): ConnectionSync {
    return {
      id: connection.id,
      name: ObjectiveSources.connectionName(connection),
      synced: ObjectiveSyncStatus.synced({
        lastSyncedAt: connection.lastSyncedAt,
        now: this.now,
      }),
      notice: ObjectivesView.noticeFor(connection),
    };
  }

  /** “Synced 6 minutes ago”, or “Not synced yet” before a first read finishes. */
  static synced(props: { lastSyncedAt: Date | null; now: Date }): string {
    return props.lastSyncedAt === null
      ? 'Not synced yet'
      : `Synced ${RelativeTime.since(props.lastSyncedAt, props.now)}`;
  }
}
