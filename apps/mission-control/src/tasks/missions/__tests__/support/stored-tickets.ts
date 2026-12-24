import type { Ticket } from '@dash/integrations-core';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

/** Ada's connection as a sync left it, holding the tickets a test names. */
export class StoredTickets {
  static async holding(
    tickets: (Pick<Ticket, 'externalId' | 'epicId'> & Partial<Ticket>)[],
  ): Promise<InMemoryObjectiveRecords> {
    const records = new InMemoryObjectiveRecords().add(
      ObjectivesFixtures.target(),
    );
    await records.replace({
      connectionId: ownedId,
      records: TrackerRecords.from({
        ...ObjectivesFixtures.snapshot(),
        tickets: tickets.map((ticket) =>
          ObjectivesFixtures.ticket({ position: 0, ...ticket }),
        ),
      }),
      truncated: false,
      droppedKeys: [],
      syncedAt: fixedNow,
    });
    return records;
  }
}
