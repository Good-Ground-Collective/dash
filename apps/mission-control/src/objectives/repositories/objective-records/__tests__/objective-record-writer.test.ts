import { sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  adaId,
  fixedNow,
  ObjectivesFixtures,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { StoredRecords } from '#src/objectives/__tests__/support/stored-records.ts';
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';

const databaseUrl = inject('databaseUrl');
const later = new Date(fixedNow.getTime() + 15 * 60_000);
const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
const afterLater = new Date(later.getTime() + 60_000);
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
      name: 'dash_test_objective_record_writer',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleObjectiveRecordWriter', () => {
  it('writes the same read twice into one set of rows and reads it back', async () => {
    await stored.records.replace(records, fixedNow);
    await stored.records.replace(records, later);

    const owned = await stored.records.owned();
    expect(owned?.records).toEqual({
      ...records,
      initiatives: records.initiatives.toSorted((left, right) =>
        left.nodeId.localeCompare(right.nodeId),
      ),
      placements: expect.arrayContaining(records.placements),
      activity: expect.arrayContaining(records.activity),
    });
    expect(owned?.lastSyncedAt).toBe(later.toISOString());
  });

  it('prunes what a later read no longer reports', async () => {
    await stored.records.replace(records, fixedNow);
    await stored.records.replace(
      {
        ...records,
        epics: records.epics.filter(({ nodeId }) => nodeId !== 'E1'),
        placements: records.placements.filter(
          ({ epicNodeId }) => epicNodeId !== 'E1',
        ),
        tickets: records.tickets.filter(
          ({ epicNodeId }) => epicNodeId !== 'E1',
        ),
        activity: [],
      },
      later,
    );

    const owned = await stored.records.owned();
    expect(owned?.records.epics.map(({ nodeId }) => nodeId)).toEqual([
      'E2',
      'E3',
    ]);
    expect(owned?.records.tickets.map(({ nodeId }) => nodeId)).toEqual(['T4']);
    expect(owned?.records.activity).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter large reads',
  () => {
    const large = StoredRecords.largeRead(records, 3_400);

    it('writes a read with more rows than one statement can bind, then prunes it', async () => {
      expect(await stored.records.replace(large, fixedNow)).toMatchObject({
        applied: true,
      });
      const written = (await stored.records.owned())?.records;
      expect(written?.tickets).toHaveLength(3_400);
      expect(written?.activity).toHaveLength(10_200);

      await stored.records.replace(records, later);
      const pruned = (await stored.records.owned())?.records;
      expect(pruned?.tickets).toHaveLength(records.tickets.length);
      expect(pruned?.activity).toHaveLength(records.activity.length);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter ordering',
  () => {
    it('drops a read that started before the one already stored', async () => {
      await stored.records.replace(records, later);

      expect(
        await stored.records.replace(
          InMemoryObjectiveRecords.empty(),
          fixedNow,
        ),
      ).toMatchObject({ applied: false });
      expect((await stored.records.owned())?.records.epics).toHaveLength(3);
    });

    it('keeps the last good rows when a later read fails, and says why', async () => {
      await stored.records.replace(records, fixedNow);
      await stored.database.writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: later,
      });

      const owned = await stored.records.owned();
      expect(owned).toMatchObject({
        lastError: 'Reading the tracker failed.',
        lastSyncedAt: fixedNow.toISOString(),
      });
      expect(owned?.records.initiatives).toHaveLength(4);
    });

    it('never prunes a person’s overlay, so parking survives a re-sync', async () => {
      await stored.records.replace(records, fixedNow);
      await stored.database.overlays.save({
        userId: adaId,
        id: 'PVT_launch',
        changes: { parked: true },
      });

      await stored.records.replace(InMemoryObjectiveRecords.empty(), later);
      await stored.records.replace(records, new Date(later.getTime() + 60_000));

      expect(
        (await stored.database.overlays.listFor({ userId: adaId })).get(
          'PVT_launch',
        ),
      ).toMatchObject({ parked: true });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter attempts',
  () => {
    it('drops a failure from a read older than the stored one', async () => {
      await stored.records.replace(records, later);
      await stored.database.writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: fixedNow,
      });

      expect(await stored.records.owned()).toMatchObject({
        lastError: null,
        lastSyncedAt: later.toISOString(),
      });
    });

    it('keeps a newer read’s failure when an older read finishes after it', async () => {
      await stored.database.writer.recordFailure({
        connectionId: ownedId,
        error: 'Reading the tracker failed.',
        attemptedAt: later,
      });
      await stored.records.replace(records, fixedNow);

      expect(await stored.records.owned()).toMatchObject({
        lastError: 'Reading the tracker failed.',
        lastSyncedAt: fixedNow.toISOString(),
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter records orphans',
  () => {
    it('records the title, link and kind of a pruned initiative and epic that has an overlay', async () => {
      await stored.records.replace(records, fixedNow);
      await stored.records.saveParked('PVT_docs');
      await stored.records.saveParked('E2');
      await stored.records.saveParked('PVT_billing');

      const result = await stored.records.replace(
        {
          ...InMemoryObjectiveRecords.empty(),
          initiatives: records.initiatives.filter(
            ({ nodeId }) => nodeId === 'PVT_billing',
          ),
        },
        later,
      );

      expect(result.orphaned).toHaveLength(2);
      expect(result.orphaned).toEqual(
        expect.arrayContaining([
          { userId: adaId, nodeId: 'PVT_docs', title: 'Docs' },
          { userId: adaId, nodeId: 'E2', title: 'Epic E2' },
        ]),
      );
      expect(result.restored).toEqual([]);
      const rows = await stored.records.orphans();
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            userId: adaId,
            nodeId: 'PVT_docs',
            kind: 'initiative',
            title: 'Docs',
            url: 'https://github.com/orgs/acme/projects/PVT_docs',
            keptAt: null,
          }),
          expect.objectContaining({
            nodeId: 'E2',
            kind: 'epic',
            title: 'Epic E2',
            url: 'https://github.com/acme/app/issues/E2',
          }),
        ]),
      );
    });

    it('reports an orphan once, however many syncs find the node still missing', async () => {
      await stored.records.replace(records, fixedNow);
      await stored.records.saveParked('PVT_docs');
      const empty = InMemoryObjectiveRecords.empty();

      const first = await stored.records.replace(empty, later);
      const second = await stored.records.replace(empty, afterLater);

      expect(first.orphaned).toHaveLength(1);
      expect(second.orphaned).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter orphans and other connections',
  () => {
    it('records no orphan for a node another connection still holds, and still orphans one nobody holds', async () => {
      await stored.database.addPersonalConnection();
      await stored.records.replace(records, fixedNow);
      await stored.records.replace(
        {
          ...InMemoryObjectiveRecords.empty(),
          initiatives: records.initiatives.filter(
            ({ nodeId }) => nodeId === 'PVT_docs',
          ),
          epics: records.epics.filter(({ nodeId }) => nodeId === 'E2'),
        },
        fixedNow,
        personalId,
      );
      await stored.records.saveParked('PVT_docs');
      await stored.records.saveParked('E2');
      await stored.records.saveParked('PVT_billing');

      const result = await stored.records.replace(
        InMemoryObjectiveRecords.empty(),
        later,
      );

      expect(result.orphaned).toEqual([
        { userId: adaId, nodeId: 'PVT_billing', title: 'Billing' },
      ]);
      expect(
        (await stored.records.orphans()).map(({ nodeId }) => nodeId),
      ).toEqual(['PVT_billing']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleObjectiveRecordWriter restores orphans',
  () => {
    it('deletes the orphan of a node a later sync reports again, and leaves the overlay', async () => {
      await stored.records.replace(records, fixedNow);
      await stored.records.saveParked('PVT_docs');
      await stored.records.replace(InMemoryObjectiveRecords.empty(), later);
      expect(await stored.records.orphans()).toHaveLength(1);

      const result = await stored.records.replace(records, afterLater);

      expect(result.restored).toEqual([{ userId: adaId, nodeId: 'PVT_docs' }]);
      expect(result.orphaned).toEqual([]);
      expect(await stored.records.orphans()).toEqual([]);
      expect(
        (await stored.database.overlays.listFor({ userId: adaId })).get(
          'PVT_docs',
        ),
      ).toMatchObject({ parked: true });
    });
  },
);

describe.skipIf(databaseUrl === null)('objective_overlay_orphan', () => {
  it('rejects an orphan whose kind is neither initiative nor epic', async () => {
    await stored.records.saveParked('PVT_docs');

    await expect(
      stored.database.database.orm.execute(
        sql`insert into objective_overlay_orphan (user_id, node_id, kind) values (${adaId}, 'PVT_docs', 'ticket')`,
      ),
    ).rejects.toThrow();
  });
});
