import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  JiraReconciling,
  jiraSiteId,
} from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { DrizzleObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const later = new Date(fixedNow.getTime() + 15 * 60_000);
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
let store: ObjectiveRecordsDatabase | undefined;

class Edges {
  static blocked(ticketNodeId: string, blockedByNodeId: string) {
    return { ticketNodeId, blockedByNodeId };
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_dependency_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveDependencyReader',
  () => {
    it('reads the edges of the latest read only, which replaces the earlier ones', async () => {
      const opened = ObjectiveRecordsDatabase.required(store);
      const stored = new StoredRecords({ database: opened });
      const reader = new DrizzleObjectiveDependencyReader({
        database: opened.database,
      });

      await stored.replace(
        {
          ...records,
          dependencies: [Edges.blocked('T1', 'T2'), Edges.blocked('T2', 'T3')],
        },
        fixedNow,
      );
      await stored.replace(
        {
          ...records,
          dependencies: [Edges.blocked('T2', 'T3'), Edges.blocked('T3', 'T4')],
        },
        later,
      );
      const edges = await reader.edgesFor({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
      });

      expect(
        edges.toSorted((left, right) =>
          left.ticketNodeId.localeCompare(right.ticketNodeId),
        ),
      ).toEqual([Edges.blocked('T2', 'T3'), Edges.blocked('T3', 'T4')]);
    });

    it('reads a Jira site’s edges, without the blocker it does not store', async () => {
      const opened = ObjectiveRecordsDatabase.required(store);
      await opened.addJiraSite({ id: jiraSiteId });
      const snapshot = JiraReconciling.snapshot();
      const blocked = TrackerRecords.from({
        ...snapshot,
        tickets: snapshot.tickets.map((ticket) =>
          ticket.externalId === '10020'
            ? { ...ticket, blockedByIds: ['10021', '19999'] }
            : ticket,
        ),
      });

      await new StoredRecords({ database: opened }).replace(
        blocked,
        fixedNow,
        jiraSiteId,
      );
      const reader = new DrizzleObjectiveDependencyReader({
        database: opened.database,
      });

      expect(
        await reader.edgesFor({
          workspaceId: foundingWorkspaceId,
          connectionId: jiraSiteId,
        }),
      ).toEqual([Edges.blocked('10020', '10021')]);
    });
  },
);
