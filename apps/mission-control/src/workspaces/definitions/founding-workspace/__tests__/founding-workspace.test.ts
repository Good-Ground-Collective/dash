import { readFile } from 'node:fs/promises';

import { asc, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');

/** Ids ordered against the sign-up times, so ownership can only follow the times. */
const people = {
  first: 'f0000000-0000-4000-8000-000000000001',
  second: '10000000-0000-4000-8000-000000000002',
  service: '00000000-0000-4000-8000-000000000003',
};

let database: PostgresDatabase | undefined;

class FoundingBackfill {
  static database(): PostgresDatabase {
    if (database === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return database;
  }

  /** Runs the migration's inserts against the migrated database. */
  static async run(): Promise<void> {
    const migration = await readFile(
      MigrationsFolder.file('0113_workspaces.sql'),
      'utf8',
    );
    const inserts = migration
      .split('--> statement-breakpoint')
      .filter((statement) => statement.trim().startsWith('INSERT'));
    for (const statement of inserts) {
      await FoundingBackfill.database().orm.execute(sql.raw(statement));
    }
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_founding_workspace',
    });
  }
});
beforeEach(async () => {
  await database?.orm.delete(workspaceTable);
  await database?.orm.delete(userTable);
});
afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)('the founding workspace backfill', () => {
  it('puts every person in the workspace, the earliest as its owner', async () => {
    await FoundingBackfill.database()
      .orm.insert(userTable)
      .values([
        {
          id: people.service,
          name: 'Bench',
          email: 'bench@service.invalid',
          kind: 'service',
          createdAt: new Date('2026-01-01T00:00:00Z'),
        },
        {
          id: people.second,
          name: 'Grace',
          email: 'grace@example.com',
          createdAt: new Date('2026-03-01T00:00:00Z'),
        },
        {
          id: people.first,
          name: 'Ada',
          email: 'ada@example.com',
          createdAt: new Date('2026-02-01T00:00:00Z'),
        },
      ]);

    await FoundingBackfill.run();

    expect(
      await FoundingBackfill.database()
        .orm.select({ id: workspaceTable.id, name: workspaceTable.name })
        .from(workspaceTable),
    ).toEqual([{ id: foundingWorkspaceId, name: 'Good Ground Collective' }]);
    expect(
      await FoundingBackfill.database()
        .orm.select({
          userId: workspaceMemberTable.userId,
          role: workspaceMemberTable.role,
        })
        .from(workspaceMemberTable)
        .orderBy(asc(workspaceMemberTable.role)),
    ).toEqual([
      { userId: people.second, role: 'member' },
      { userId: people.first, role: 'owner' },
    ]);
  });

  it('inserts nothing when there is no person', async () => {
    await FoundingBackfill.database().orm.insert(userTable).values({
      id: people.service,
      name: 'Bench',
      email: 'bench@service.invalid',
      kind: 'service',
    });

    await FoundingBackfill.run();

    expect(
      await FoundingBackfill.database().orm.select().from(workspaceTable),
    ).toEqual([]);
    expect(
      await FoundingBackfill.database().orm.select().from(workspaceMemberTable),
    ).toEqual([]);
  });
});
