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
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const graceWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

const databaseUrl = inject('databaseUrl');
const later = new Date(fixedNow.getTime() + 15 * 60_000);
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
let store: ObjectiveRecordsDatabase | undefined;

const stored = {
  get database(): ObjectiveRecordsDatabase {
    return ObjectiveRecordsDatabase.required(store);
  },
  get records(): StoredRecords {
    return new StoredRecords({ database: stored.database });
  },
};

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_detail_rows',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('ObjectiveDetailRows', () => {
  const launch = { workspaceId: foundingWorkspaceId, nodeId: 'PVT_launch' };

  it('stores an objective’s description and engineer and reads one back by its node id', async () => {
    await stored.records.replace(records, fixedNow);

    expect(await stored.database.reader.detailFor(launch)).toEqual({
      nodeId: 'PVT_launch',
      level: 'initiative',
      description: '## Launch\n\nShip the new billing flow.',
      engineer: null,
    });
    expect(
      await stored.database.reader.detailFor({
        workspaceId: foundingWorkspaceId,
        nodeId: 'E1',
      }),
    ).toMatchObject({
      level: 'epic',
      engineer: {
        name: 'Grace Hopper',
        source: 'jira-idea',
        inherited: true,
      },
    });
  });

  it('replaces the detail of a later read and prunes the detail of a node it no longer reports', async () => {
    await stored.records.replace(records, fixedNow);
    await stored.records.replace(
      {
        ...records,
        details: records.details
          .filter(({ nodeId }) => nodeId !== 'E1')
          .map((detail) =>
            detail.nodeId === 'PVT_launch'
              ? { ...detail, description: null }
              : detail,
          ),
      },
      later,
    );

    expect(await stored.database.reader.detailFor(launch)).toMatchObject({
      description: null,
    });
    expect(
      await stored.database.reader.detailFor({
        workspaceId: foundingWorkspaceId,
        nodeId: 'E1',
      }),
    ).toBeNull();
  });

  it('reads nothing of another person’s connection, and keeps detail out of the stored records', async () => {
    await stored.records.replace(records, fixedNow);

    expect(
      await stored.database.reader.detailFor({
        workspaceId: graceWorkspaceId,
        nodeId: 'PVT_launch',
      }),
    ).toBeNull();
    expect(await stored.records.owned()).not.toHaveProperty('records.details');
  });
});
