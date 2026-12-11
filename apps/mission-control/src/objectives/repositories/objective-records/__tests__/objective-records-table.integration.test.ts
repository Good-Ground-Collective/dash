import { readFile } from 'node:fs/promises';

import { eq, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  fixedNow,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';

const databaseUrl = inject('databaseUrl');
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

/** Runs the statements of a migration that start with `prefix` again, on rows written after the suite migrated, as production's were. */
class MigrationStatements {
  static async apply(props: {
    database: ObjectiveRecordsDatabase;
    file: string;
    prefix?: string;
  }): Promise<void> {
    const statements = (
      await readFile(MigrationsFolder.file(props.file), 'utf8')
    ).split('--> statement-breakpoint');
    for (const statement of statements.filter((text) =>
      text.trimStart().startsWith(props.prefix ?? ''),
    )) {
      await props.database.database.orm.execute(sql.raw(statement));
    }
  }
}

const unmigrated = {
  connectionId: ownedId,
  url: 'https://example.com/work',
  priority: null,
  lastActivityAt: fixedNow,
  syncedAt: fixedNow,
  statusName: 'To do',
  stage: 'todo',
} as const;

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

      await MigrationStatements.apply({
        database,
        file: '0014_personal_objectives_cleared.sql',
      });

      const remaining = await database.database.orm
        .select({ connectionId: objectiveSyncTable.connectionId })
        .from(objectiveSyncTable);
      expect(remaining).toEqual([{ connectionId: ownedId }]);
    });
  },
);

describe.skipIf(databaseUrl === null)('0050_objective_status_stages', () => {
  it('backfills a closed row as Done and leaves an open row as To do, in every objective table', async () => {
    const database = ObjectiveRecordsDatabase.required(store);
    const { orm } = database.database;
    await orm.insert(objectiveInitiativeTable).values([
      { ...unmigrated, nodeId: 'init-open', title: 'Open', state: 'open' },
      { ...unmigrated, nodeId: 'init-shut', title: 'Shut', state: 'closed' },
    ]);
    await orm.insert(objectiveEpicTable).values([
      { ...unmigrated, nodeId: 'epic-open', title: 'Open', state: 'open' },
      { ...unmigrated, nodeId: 'epic-shut', title: 'Shut', state: 'closed' },
    ]);
    await orm.insert(objectiveTicketTable).values([
      {
        ...unmigrated,
        nodeId: 'ticket-open',
        title: 'Open',
        state: 'open',
        epicNodeId: 'epic-open',
        position: 0,
      },
      {
        ...unmigrated,
        nodeId: 'ticket-shut',
        title: 'Shut',
        state: 'closed',
        epicNodeId: 'epic-open',
        position: 1,
      },
    ]);

    await MigrationStatements.apply({
      database,
      file: '0050_objective_status_stages.sql',
      prefix: 'UPDATE',
    });

    for (const table of [
      objectiveInitiativeTable,
      objectiveEpicTable,
      objectiveTicketTable,
    ]) {
      const rows = await orm
        .select({
          title: table.title,
          statusName: table.statusName,
          stage: table.stage,
        })
        .from(table);
      expect(rows.toSorted((a, b) => a.title.localeCompare(b.title))).toEqual([
        { title: 'Open', statusName: 'To do', stage: 'todo' },
        { title: 'Shut', statusName: 'Done', stage: 'done' },
      ]);
    }
  });
});

describe.skipIf(databaseUrl === null)('objective_detail', () => {
  it('goes with its connection, and leaves another connection’s rows', async () => {
    const database = ObjectiveRecordsDatabase.required(store);
    await database.addPersonalConnection();
    const { orm } = database.database;
    const row = {
      level: 'epic',
      description: 'Text',
      engineerName: 'Grace',
      engineerAvatarUrl: null,
      engineerSource: 'github-assignee',
      engineerInherited: false,
      syncedAt: fixedNow,
    } as const;
    await orm.insert(objectiveDetailTable).values([
      { ...row, connectionId: ownedId, nodeId: 'E1' },
      { ...row, connectionId: personalId, nodeId: 'E1' },
    ]);

    await orm.delete(connectionTable).where(eq(connectionTable.id, personalId));

    const remaining = await orm
      .select({ connectionId: objectiveDetailTable.connectionId })
      .from(objectiveDetailTable);
    expect(remaining).toEqual([{ connectionId: ownedId }]);
  });
});
