import type { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';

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
    return this.database.writer.replace({
      connectionId,
      records: read,
      truncated: false,
      syncedAt,
    });
  }

  async owned() {
    const [owned] = await this.database.reader.recordsFor({
      connectedBy: adaId,
    });
    return owned;
  }

  async saveParked(nodeId: string) {
    await this.database.overlays.save({
      userId: adaId,
      id: nodeId,
      changes: { parked: true },
    });
  }

  async orphans() {
    return this.database.database.orm
      .select()
      .from(objectiveOverlayOrphanTable);
  }

  /** A read of `tickets` tickets, three activity rows each: more rows than one statement can bind. */
  static largeRead(base: ObjectiveRecords, tickets: number): ObjectiveRecords {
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
