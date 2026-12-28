import { eq } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Writes reads into a test database through the writer and reads back what it stored. */
export class StoredRecords {
  private readonly database: ObjectiveRecordsDatabase;

  constructor(props: { database: ObjectiveRecordsDatabase }) {
    this.database = props.database;
  }

  async replace(
    read: ObjectiveRecords,
    syncedAt: Date,
    connectionId = ownedId,
  ) {
    const [connection] = await this.database.database.system
      .select({ workspaceId: connectionTable.workspaceId })
      .from(connectionTable)
      .where(eq(connectionTable.id, connectionId));
    return this.database.writer.replace({
      workspaceId: connection?.workspaceId ?? foundingWorkspaceId,
      connectionId,
      records: read,
      truncated: false,
      droppedKeys: [],
      syncedAt,
    });
  }

  async owned() {
    const [owned] = await this.database.reader.recordsFor({
      workspaceId: foundingWorkspaceId,
    });
    return owned;
  }

  async saveParked(nodeId: string) {
    await this.database.overlays.save({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      id: nodeId,
      changes: { parked: true },
    });
  }

  async orphans() {
    return this.database.database.system
      .select()
      .from(objectiveOverlayOrphanTable);
  }

  /** Bulk inserts ran about eight times slower on the shared CI runner than locally and crossed vitest's 5 s default. */
  static bulkWriteTimeoutMs(): number {
    return 20_000;
  }

  /**
   * A read of `tickets` tickets, three activity rows each: more rows than one statement can bind.
   * An activity row binds 7 columns, so one statement holds 8,571 (60,000 / 7): 2,900 tickets at
   * 3 kinds is 8,700, just past it.
   */
  static largeRead(base: ObjectiveRecords, tickets = 2_900): ObjectiveRecords {
    const kinds = [
      'ticket_closed',
      'pull_request_merged',
      'commented',
    ] as const;
    const [template] = base.tickets;
    const bulk = Array.from({ length: tickets }, (_, index) => ({
      ...template!,
      nodeId: `BULK${String(index)}`,
      position: index,
    }));
    return {
      ...base,
      tickets: bulk,
      activity: bulk.flatMap(({ nodeId, url }) =>
        kinds.map((kind) => ({
          ticketNodeId: nodeId,
          kind,
          occurredAt: fixedNow.toISOString(),
          actor: null,
          url,
        })),
      ),
    };
  }
}
