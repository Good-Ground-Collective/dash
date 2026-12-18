import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { PlacementCases } from '#src/objectives/__tests__/support/cases/placement-cases.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  graceId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_objective_record_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleObjectiveRecordReader', () => {
  it('finds owned connections of the providers asked for', async () => {
    const reader = ObjectiveRecordsDatabase.required(store).reader;

    expect(
      await reader.syncTargets({ providers: ['github'], limit: 10 }),
    ).toEqual([
      {
        connectionId: ownedId,
        provider: 'github',
        installationId: '42',
        account: { login: 'acme', kind: 'organization' },
        connectedBy: adaId,
        suspended: false,
        lastAttemptedAt: null,
        rateLimitedUntil: null,
      },
    ]);
    expect(
      await reader.syncTargets({ providers: ['jira'], limit: 10 }),
    ).toEqual([]);
    expect(
      await reader.syncTargets({
        providers: ['github'],
        connectedBy: graceId,
        limit: 10,
      }),
    ).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader pauses',
  () => {
    it('offers the last attempt and the time a spent budget is back, until a later failure or good read clears it', async () => {
      const { reader, writer } = ObjectiveRecordsDatabase.required(store);
      const budgetBack = new Date('2026-11-29T13:00:00Z');
      const targetNow = async () => {
        const [target] = await reader.syncTargets({
          providers: ['github'],
          limit: 1,
        });
        return target;
      };

      await writer.recordFailure({
        connectionId: ownedId,
        error: 'Rate limited',
        attemptedAt: fixedNow,
        rateLimitedUntil: budgetBack,
      });
      expect(await targetNow()).toMatchObject({
        lastAttemptedAt: fixedNow,
        rateLimitedUntil: budgetBack,
      });

      await writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: new Date(fixedNow.getTime() + 1000),
      });
      expect((await targetNow())?.rateLimitedUntil).toBeNull();

      await writer.recordFailure({
        connectionId: ownedId,
        error: 'Rate limited',
        attemptedAt: new Date(fixedNow.getTime() + 2000),
        rateLimitedUntil: budgetBack,
      });
      await writer.replace({
        connectionId: ownedId,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: [],
        syncedAt: new Date(fixedNow.getTime() + 3000),
      });
      expect((await targetNow())?.rateLimitedUntil).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader stored records',
  () => {
    it('lists a connection’s objectives only once it has been read', async () => {
      const { reader, writer } = ObjectiveRecordsDatabase.required(store);
      expect(await reader.recordsFor({ connectedBy: adaId })).toEqual([]);

      await writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });

      expect(await reader.recordsFor({ connectedBy: adaId })).toEqual([
        expect.objectContaining({
          connectionId: ownedId,
          lastSyncedAt: null,
          lastError: 'Reading the tracker failed.',
        }),
      ]);
    });
  },
);

describe('DrizzleObjectiveRecordReader placements', () => {
  PlacementCases.register({
    label: 'postgres',
    skip: databaseUrl === null,
    reset: async () => {
      await store?.reset();
    },
    reader: () => ObjectiveRecordsDatabase.required(store).reader,
    writer: () => ObjectiveRecordsDatabase.required(store).writer,
  });

  it.skipIf(databaseUrl === null)(
    'postgres: lists a read connection with no stored records as empty groups',
    async () => {
      const { reader, writer } = ObjectiveRecordsDatabase.required(store);
      expect(await reader.placementsFor({ connectedBy: adaId })).toEqual([]);

      await writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });

      expect(await reader.placementsFor({ connectedBy: adaId })).toEqual([
        {
          connectionId: ownedId,
          records: { initiatives: [], epics: [], placements: [] },
        },
      ]);
    },
  );
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader personal accounts',
  () => {
    it('offers a personal account to read only once it holds a Projects token', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addPersonalConnection();
      const readableIds = async (props: { connectionId?: string } = {}) =>
        (
          await database.reader.syncTargets({
            providers: ['github'],
            limit: 10,
            ...props,
          })
        ).map((target) => target.connectionId);

      expect(await readableIds()).toEqual([ownedId]);
      expect(await readableIds({ connectionId: personalId })).toEqual([]);

      await database.addProjectsToken();

      expect(await readableIds()).toEqual([ownedId, personalId]);
      expect(await readableIds({ connectionId: personalId })).toEqual([
        personalId,
      ]);
    });

    it('lists no objectives for a personal account without a token, even with an error stored', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      const { reader, writer } = database;
      await database.addPersonalConnection();
      await writer.recordFailure({
        connectionId: personalId,
        error: 'Add a Projects token to read a personal account.',
        attemptedAt: fixedNow,
      });

      expect(await reader.recordsFor({ connectedBy: adaId })).toEqual([]);
    });

    it('lists a personal account’s objectives, and why its last read failed, once it holds a token', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      const { reader, writer } = database;
      await database.addPersonalConnection();
      await database.addProjectsToken();
      await writer.recordFailure({
        connectionId: personalId,
        error:
          'Your Projects token was rejected; add a new one in Settings › GitHub',
        attemptedAt: fixedNow,
      });

      expect(await reader.recordsFor({ connectedBy: adaId })).toEqual([
        expect.objectContaining({
          connectionId: personalId,
          provider: 'github',
          accountLogin: 'ada',
          lastError:
            'Your Projects token was rejected; add a new one in Settings › GitHub',
        }),
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader Jira sites',
  () => {
    const siteId = '10000000-0000-4000-8000-0000000000a1';
    const bareSiteId = '10000000-0000-4000-8000-0000000000a2';

    it('offers a Jira site that holds credentials, and not one without', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: siteId });
      await database.addJiraSite({ id: bareSiteId, withCredential: false });

      const targets = await database.reader.syncTargets({
        providers: ['jira'],
        limit: 10,
      });

      expect(targets).toEqual([
        {
          connectionId: siteId,
          provider: 'jira',
          installationId: null,
          account: { login: 'Ada Example', kind: 'user' },
          connectedBy: adaId,
          suspended: false,
          lastAttemptedAt: null,
          rateLimitedUntil: null,
        },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordReader Jira site records',
  () => {
    const siteId = '10000000-0000-4000-8000-0000000000a1';

    it('lists a Jira site’s objectives with the followed keys Jira could not find', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: siteId });
      await database.writer.replace({
        connectionId: siteId,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: ['DL-99'],
        syncedAt: fixedNow,
      });

      expect(await database.reader.recordsFor({ connectedBy: adaId })).toEqual([
        expect.objectContaining({
          connectionId: siteId,
          provider: 'jira',
          accountLogin: 'Ada Example',
          site: 'acme.atlassian.net',
          droppedKeys: ['DL-99'],
        }),
      ]);
    });

    it('keeps the dropped keys through a failed read and replaces them with the next good one', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addJiraSite({ id: siteId });
      const read = async () =>
        (await database.reader.recordsFor({ connectedBy: adaId }))[0];
      await database.writer.replace({
        connectionId: siteId,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: ['DL-99'],
        syncedAt: fixedNow,
      });

      await database.writer.recordFailure({
        connectionId: siteId,
        error: 'Jira answered 503. Dash tries again at the next sync.',
        attemptedAt: new Date(fixedNow.getTime() + 1000),
      });
      expect(await read()).toMatchObject({
        droppedKeys: ['DL-99'],
        lastError: 'Jira answered 503. Dash tries again at the next sync.',
      });

      await database.writer.replace({
        connectionId: siteId,
        records: InMemoryObjectiveRecords.empty(),
        truncated: false,
        droppedKeys: [],
        syncedAt: new Date(fixedNow.getTime() + 2000),
      });
      expect(await read()).toMatchObject({ droppedKeys: [], lastError: null });
    });
  },
);
