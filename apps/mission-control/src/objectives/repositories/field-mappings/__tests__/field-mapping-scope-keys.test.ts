import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { GithubSeverityReads } from '#src/objectives/__tests__/support/field-mappings/github-severity-reads.ts';
import { ownedId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  acme,
  severity,
  StoredFieldMappings,
} from '#src/objectives/repositories/field-mappings/__tests__/support/stored-field-mappings.ts';
import { trackerMappingSeenValueTable } from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { StoredTicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const stored = new StoredFieldMappings();
const gracesId = '10000000-0000-4000-8000-0000000000b2';

beforeAll(async () => {
  await stored.open({
    serverUrl: databaseUrl,
    name: 'dash_test_field_mapping_reads',
  });
});

beforeEach(async () => {
  await stored.reset();
});

afterAll(async () => {
  await stored.close();
});

class AcmeReads {
  /** What a read of two High tickets through `connectionId` resolves their priorities to. */
  static async priorities(connectionId: string) {
    const fieldMappings = stored.repository();
    const snapshot = GithubSeverityReads.of({ T1: ['acme'], T2: ['acme'] });
    const mapped = await new StoredTicketPriorityMapping({
      fieldMappings,
      resolver: new StoredFieldMappingResolver({ fieldMappings }),
    }).apply({
      connectionId,
      provider: 'github',
      records: TrackerRecords.from(snapshot),
      tickets: snapshot.tickets,
    });
    return mapped.tickets.map(({ priority }) => priority);
  }
}

describe.skipIf(databaseUrl === null)(
  'a read through the stored mapping',
  () => {
    it('maps each ticket and counts the tickets that carry each value', async () => {
      await stored.chooseSeverity();

      expect(await AcmeReads.priorities(ownedId)).toEqual(['P1', 'P1']);

      const seen = await stored.database.database.orm
        .select()
        .from(trackerMappingSeenValueTable)
        .where(eq(trackerMappingSeenValueTable.kind, 'priority'));
      expect(
        seen.map(({ value, ticketCount }) => [value, ticketCount]),
      ).toEqual([['High', 2]]);
    });

    it('gives another connection of the workspace the same mapping', async () => {
      await stored.database.addGracesConnection({
        id: gracesId,
        workspaceId: foundingWorkspaceId,
      });
      await stored.chooseSeverity();
      await AcmeReads.priorities(ownedId);
      await stored.repository().setValue({
        ...acme,
        setting: 'value',
        fieldId: severity.id,
        rawValue: 'High',
        priority: 'P2',
      });

      expect(await AcmeReads.priorities(gracesId)).toEqual(['P2', 'P2']);
    });
  },
);
