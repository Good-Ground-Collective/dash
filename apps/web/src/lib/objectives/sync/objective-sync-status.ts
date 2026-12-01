import { z } from 'zod';
import type { Objectives } from '#lib/api/objectives-contracts.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import { ObjectiveSources } from '#lib/objectives/sync/objective-sources.ts';
import { ObjectivesView } from '#lib/objectives/objectives-view.ts';

type Connection = Objectives['connections'][number];

/** One connection's last read as the page words it. */
export interface ConnectionSync {
  id: string;
  login: string;
  /** “Synced 6 minutes ago”, or “Not synced yet” before its first read finishes. */
  synced: string;
  /** What its last read said that needs attention, or null. */
  notice: string | null;
}

/** The connections of one tracker. */
export interface SourceSync {
  provider: string;
  label: string;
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
    const sources = new Map<string, SourceSync>();
    for (const connection of this.connections) {
      const source = sources.get(connection.provider) ?? {
        provider: connection.provider,
        label: ObjectiveSources.label(connection.provider),
        connections: [],
      };
      source.connections.push(this.sync(connection));
      sources.set(connection.provider, source);
    }
    return [...sources.values()];
  }

  private sync(connection: Connection): ConnectionSync {
    return {
      id: connection.id,
      login: connection.accountLogin,
      synced:
        connection.lastSyncedAt === null
          ? 'Not synced yet'
          : `Synced ${RelativeTime.since(connection.lastSyncedAt, this.now)}`,
      notice: ObjectivesView.noticeFor(connection),
    };
  }
}
