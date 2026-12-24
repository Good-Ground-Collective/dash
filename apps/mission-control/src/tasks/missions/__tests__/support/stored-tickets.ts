import type { Ticket } from '@dash/integrations-core';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

type NamedTicket = Pick<Ticket, 'externalId' | 'epicId'> & Partial<Ticket>;

/** Ada's connections as a sync left them, holding the tickets a test names. */
export class StoredTickets {
  static async holding(
    tickets: NamedTicket[],
  ): Promise<InMemoryObjectiveRecords> {
    const records = new InMemoryObjectiveRecords();
    await StoredTickets.add({ records, connectionId: ownedId, tickets });
    return records;
  }

  /** Another connection of Ada's, read after those already added. */
  static async add(props: {
    records: InMemoryObjectiveRecords;
    connectionId: string;
    tickets: NamedTicket[];
  }): Promise<void> {
    const { records, connectionId } = props;
    records.add(ObjectivesFixtures.target({ connectionId }));
    await records.replace({
      connectionId,
      records: TrackerRecords.from({
        ...ObjectivesFixtures.snapshot(),
        tickets: props.tickets.map((ticket) =>
          ObjectivesFixtures.ticket({ position: 0, ...ticket }),
        ),
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
  }
}
