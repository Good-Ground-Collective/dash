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

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import {
  type RequestScopedFixture,
  requestScopedFixtures,
} from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixtures.ts';
import { SeededRequestParents } from '#src/workspaces/__tests__/support/request-scoped/seeded-request-parents.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = SeededRequestParents;
let database: PostgresDatabase;

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_request_scoped_tables',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await SeededRequestParents.seed(database);
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await database.close();
  }
});

describe.skipIf(databaseUrl === null).each(requestScopedTables)(
  '%s row security',
  (name) => {
    const fixture: RequestScopedFixture = requestScopedFixtures[name];
    const ownRow = () => expect.objectContaining(fixture.row(own));
    const otherRow = () => expect.objectContaining(fixture.row(other));

    beforeEach(async () => {
      if (!fixture.storedWithParents) {
        await database.system.delete(fixture.table);
        await database.system
          .insert(fixture.table)
          .values([fixture.row(own), fixture.row(other)]);
      }
    });

    it('shows only the workspace’s rows to a query with no filter', async () => {
      const seen = await database.inWorkspace(own.workspaceId, (tx) =>
        tx.select().from(fixture.table),
      );

      expect(seen).toEqual([ownRow()]);
    });

    it('changes no row of another workspace', async () => {
      const changed = await database.inWorkspace(own.workspaceId, (tx) =>
        tx.update(fixture.table).set(fixture.change).returning(),
      );

      expect(changed).toHaveLength(1);
      await expect(
        database.system.select().from(fixture.table),
      ).resolves.toEqual(expect.arrayContaining([otherRow()]));
    });
  },
);

describe.skipIf(databaseUrl === null)('a workspace’s work', () => {
  it('runs as a role that row-level security applies to', async () => {
    const role = await database.inWorkspace(own.workspaceId, (tx) =>
      tx.execute(
        sql`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
      ),
    );

    expect(role.rows).toEqual([
      { name: 'mission_control_app', rolsuper: false, rolbypassrls: false },
    ]);
  });

  it('refuses a task that carries another workspace’s id', async () => {
    const insert = database.inWorkspace(own.workspaceId, (tx) =>
      tx.insert(taskTable).values({
        workspaceId: other.workspaceId,
        threadId: other.thread,
        origin: 'new',
        ownerUserId: other.bench,
        benchName: 'bench',
        kind: 'research',
        question: 'planted',
      }),
    );

    await expect(insert).rejects.toMatchObject({
      cause: {
        message: expect.stringContaining(
          'new row violates row-level security policy',
        ),
      },
    });
  });

  it('shows the restricted role no task when its transaction names no workspace', async () => {
    await database.inWorkspace(own.workspaceId, (tx) =>
      tx.select().from(taskTable),
    );

    const seen = await database.system.transaction(async (tx) => {
      await tx.execute(sql`set local role mission_control_app`);
      return tx.select().from(taskTable);
    });

    expect(seen).toEqual([]);
  });

  it('forces row-level security on no table', async () => {
    const forced = await database.system.execute(
      sql`select relname from pg_class where relforcerowsecurity`,
    );

    expect(forced.rows).toEqual([]);
  });
});
