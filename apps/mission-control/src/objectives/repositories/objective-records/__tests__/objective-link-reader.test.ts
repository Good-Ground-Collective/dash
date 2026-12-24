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
  adaId,
  fixedNow,
  graceId,
  ObjectivesFixtures,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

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

describe.skipIf(databaseUrl === null)('DrizzleObjectiveLinkReader', () => {
  async function readerOverStoredRecords(): Promise<DrizzleObjectiveLinkReader> {
    const database = ObjectiveRecordsDatabase.required(store);
    await new StoredRecords({ database }).replace(records, fixedNow);
    return new DrizzleObjectiveLinkReader({ database: database.database });
  }

  it('reads the level, URL and provider of an initiative and an epic by node id', async () => {
    const reader = await readerOverStoredRecords();

    expect(
      await reader.linkFor({ connectedBy: adaId, nodeId: 'PVT_launch' }),
    ).toEqual({
      level: 'initiative',
      provider: 'github',
      url: 'https://github.com/orgs/acme/projects/PVT_launch',
    });
    expect(await reader.linkFor({ connectedBy: adaId, nodeId: 'E1' })).toEqual({
      level: 'epic',
      provider: 'github',
      url: 'https://github.com/acme/app/issues/E1',
    });
  });

  it('finds nothing for an unknown node or another person’s connection', async () => {
    const reader = await readerOverStoredRecords();

    expect(
      await reader.linkFor({ connectedBy: adaId, nodeId: 'nope' }),
    ).toBeNull();
    expect(
      await reader.linkFor({ connectedBy: graceId, nodeId: 'E1' }),
    ).toBeNull();
  });
});
