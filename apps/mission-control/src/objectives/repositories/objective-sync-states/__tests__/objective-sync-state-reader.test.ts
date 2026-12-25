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
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { DrizzleObjectiveSyncStateReader } from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';

const databaseUrl = inject('databaseUrl');
const siteId = '10000000-0000-4000-8000-0000000000a1';
const resetAt = new Date('2099-01-01T10:15:00Z');
let store: ObjectiveRecordsDatabase | undefined;

class Stored {
  static states(): DrizzleObjectiveSyncStateReader {
    return new DrizzleObjectiveSyncStateReader({
      database: ObjectiveRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_sync_state_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleObjectiveSyncStateReader', () => {
  it('reads the owner before any read, then what the last read recorded', async () => {
    const database = ObjectiveRecordsDatabase.required(store);
    await database.addJiraSite({ id: siteId });

    expect(await Stored.states().stateOf({ connectionId: siteId })).toEqual({
      provider: 'jira',
      ownerUserId: adaId,
      lastError: null,
      rateLimitedUntil: null,
    });

    await database.writer.recordFailure({
      connectionId: siteId,
      error: 'Reading Jira failed.',
      attemptedAt: new Date('2099-01-01T10:00:00Z'),
      rateLimitedUntil: resetAt,
    });
    expect(
      await Stored.states().stateOf({ connectionId: siteId }),
    ).toMatchObject({
      lastError: 'Reading Jira failed.',
      rateLimitedUntil: resetAt,
    });
  });

  it('answers null for a connection that is gone', async () => {
    expect(await Stored.states().stateOf({ connectionId: siteId })).toBeNull();
  });
});
