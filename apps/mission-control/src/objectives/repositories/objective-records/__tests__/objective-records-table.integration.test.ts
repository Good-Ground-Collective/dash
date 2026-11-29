import { readFile } from 'node:fs/promises';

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
import { TrackerRecords } from '#src/objectives/services/tracker-records/tracker-records.ts';
import { objectiveOverlayOrphanTable } from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';

const databaseUrl = inject('databaseUrl');
const migration = new URL(
  '../../../../../drizzle/0014_personal_objectives_cleared.sql',
  import.meta.url,
);
let store: ObjectiveRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await ObjectiveRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_personal_objectives_cleared',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

/** Runs the migration again on rows written after the suite migrated, as production's were. */
class PersonalObjectivesCleared {
  static async apply(database: ObjectiveRecordsDatabase): Promise<void> {
    const statements = (await readFile(migration, 'utf8')).split(
      '--> statement-breakpoint',
    );
    for (const statement of statements) {
      await database.database.orm.execute(sql.raw(statement));
    }
  }
}

describe.skipIf(databaseUrl === null)(
  '0014_personal_objectives_cleared',
  () => {
    it('clears a personal account’s stored error and keeps an organisation’s', async () => {
      const database = ObjectiveRecordsDatabase.required(store);
      await database.addPersonalConnection();
      for (const connectionId of [ownedId, personalId]) {
        await database.writer.recordFailure({
          connectionId,
          error: 'Reading the tracker failed.',
          attemptedAt: fixedNow,
        });
      }

      await PersonalObjectivesCleared.apply(database);

      const remaining = await database.database.orm
        .select({ connectionId: objectiveSyncTable.connectionId })
        .from(objectiveSyncTable);
      expect(remaining).toEqual([{ connectionId: ownedId }]);
    });
  },
);

const records = TrackerRecords.from(ObjectivesFixtures.snapshot());
const later = new Date(fixedNow.getTime() + 15 * 60_000);

class Orphans {
  static async replace(read: typeof records, syncedAt: Date) {
    return ObjectiveRecordsDatabase.required(store).writer.replace({
      connectionId: ownedId,
      records: read,
      truncated: false,
      syncedAt,
    });
  }

  static async saveParked(nodeId: string) {
    await ObjectiveRecordsDatabase.required(store).overlays.save({
      userId: adaId,
      id: nodeId,
      changes: { parked: true },
    });
  }

  static async stored() {
    return ObjectiveRecordsDatabase.required(store)
      .database.orm.select()
      .from(objectiveOverlayOrphanTable);
  }
}

describe.skipIf(databaseUrl === null)(
  'records orphans when a sync prunes an overlaid node',
  () => {
    it('records the title, link and kind of a pruned initiative and epic that has an overlay', async () => {
      await Orphans.replace(records, fixedNow);
      await Orphans.saveParked('PVT_docs');
      await Orphans.saveParked('E2');
      await Orphans.saveParked('PVT_billing');

      const result = await Orphans.replace(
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
      const stored = await Orphans.stored();
      expect(stored).toHaveLength(2);
      expect(stored).toEqual(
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
  },
);

describe.skipIf(databaseUrl === null)('reports an orphan once', () => {
  it('reports an orphan once, however many syncs find the node still missing', async () => {
    await Orphans.replace(records, fixedNow);
    await Orphans.saveParked('PVT_docs');
    const empty = InMemoryObjectiveRecords.empty();

    const first = await Orphans.replace(empty, later);
    const second = await Orphans.replace(
      empty,
      new Date(later.getTime() + 60_000),
    );

    expect(first.orphaned).toHaveLength(1);
    expect(second.orphaned).toEqual([]);
  });
});

describe.skipIf(databaseUrl === null)(
  'clears the orphan of a node that comes back',
  () => {
    it('deletes the orphan of a node a later sync reports again, and leaves the overlay', async () => {
      await Orphans.replace(records, fixedNow);
      await Orphans.saveParked('PVT_docs');
      await Orphans.replace(InMemoryObjectiveRecords.empty(), later);
      expect(await Orphans.stored()).toHaveLength(1);

      const result = await Orphans.replace(
        records,
        new Date(later.getTime() + 60_000),
      );

      expect(result.restored).toEqual([{ userId: adaId, nodeId: 'PVT_docs' }]);
      expect(result.orphaned).toEqual([]);
      expect(await Orphans.stored()).toEqual([]);
      expect(
        (
          await ObjectiveRecordsDatabase.required(store).overlays.listFor({
            userId: adaId,
          })
        ).get('PVT_docs'),
      ).toMatchObject({ parked: true });
    });
  },
);
