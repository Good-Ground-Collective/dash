import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

const databaseUrl = inject('databaseUrl');
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_link_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

class LinkReading {
  static async overStoredRecords(): Promise<DrizzleObjectiveLinkReader> {
    const database = ObjectiveRecordsDatabase.required(store);
    await new StoredRecords({ database }).replace(records, fixedNow);
    return new DrizzleObjectiveLinkReader({ database: database.database });
  }
}

describe.skipIf(databaseUrl === null)('DrizzleObjectiveLinkReader', () => {
  it('reads the level, URL and provider of an initiative and an epic by node id', async () => {
    const reader = await LinkReading.overStoredRecords();

    expect(
      await reader.linkFor({
        workspaceId: foundingWorkspaceId,
        nodeId: 'PVT_launch',
      }),
    ).toEqual({
      level: 'initiative',
      provider: 'github',
      url: 'https://github.com/orgs/acme/projects/PVT_launch',
    });
    expect(
      await reader.linkFor({ workspaceId: foundingWorkspaceId, nodeId: 'E1' }),
    ).toEqual({
      level: 'epic',
      provider: 'github',
      url: 'https://github.com/acme/app/issues/E1',
    });
  });

  it('finds nothing for an unknown node or another workspace’s connection', async () => {
    const reader = await LinkReading.overStoredRecords();

    expect(
      await reader.linkFor({
        workspaceId: foundingWorkspaceId,
        nodeId: 'nope',
      }),
    ).toBeNull();
    expect(
      await reader.linkFor({ workspaceId: otherWorkspaceId, nodeId: 'E1' }),
    ).toBeNull();
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveLinkReader copies',
  () => {
    it('takes a node two connections hold from the one whose last read worked, within the workspace', async () => {
      const reader = await LinkReading.overStoredRecords();
      const database = ObjectiveRecordsDatabase.required(store);
      const gracesId = '10000000-0000-4000-8000-000000000003';
      await database.addGracesConnection({
        id: gracesId,
        workspaceId: foundingWorkspaceId,
      });
      await new StoredRecords({ database }).replace(
        {
          ...records,
          epics: records.epics.map((epic) => ({
            ...epic,
            url: `https://github.com/beta/app/issues/${epic.nodeId}`,
          })),
        },
        fixedNow,
        gracesId,
      );
      const epic = { workspaceId: foundingWorkspaceId, nodeId: 'E1' };
      const before = await reader.linkFor(epic);

      await database.writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });

      expect(before?.url).toBe('https://github.com/acme/app/issues/E1');
      expect((await reader.linkFor(epic))?.url).toBe(
        'https://github.com/beta/app/issues/E1',
      );
    });
  },
);
