import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type {
  DatabaseExecutor,
  PostgresDatabase,
} from '#src/platform/services/database/database.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { requestScopedOwners } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { requestScopedFixtures } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixtures.ts';
import { TwoWorkspaces } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = TwoWorkspaces;
const violation = {
  cause: {
    message: expect.stringContaining(
      'new row violates row-level security policy',
    ),
  },
};
let database: PostgresDatabase;

class ScopedRows {
  /** The workspace or connection each visible row belongs to, read with no filter. */
  static async owners(
    executor: Pick<PostgresDatabase['system'], 'execute'>,
    table: string,
    column: string,
  ): Promise<unknown[]> {
    const result = await executor.execute(
      sql`select ${sql.identifier(column)} as owner from ${sql.identifier(table)}`,
    );
    return result.rows.map((row) => row['owner']);
  }

  static async seed(executor: DatabaseExecutor): Promise<void> {
    for (const table of requestScopedTables) {
      for (const rows of [own, other]) {
        await requestScopedFixtures[table].seed(executor, rows);
      }
    }
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_request_scoped_tables',
    });
    await database.system.execute(sql`truncate "user", workspace cascade`);
    await TwoWorkspaces.store(database);
    await ScopedRows.seed(database.system);
  }
});

afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)('request-scoped work', () => {
  it('runs as a role that row-level security applies to', async () => {
    const role = await database.inWorkspace(own.workspace, (tx) =>
      tx.execute(
        sql`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
      ),
    );

    expect(role.rows).toEqual([
      { name: 'mission_control_app', rolsuper: false, rolbypassrls: false },
    ]);
  });

  it('shows the restricted role no task when its transaction names no workspace', async () => {
    await database.inWorkspace(own.workspace, (tx) =>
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

describe.skipIf(databaseUrl === null).each(requestScopedTables)(
  '%s under row-level security',
  (table) => {
    const fixture = requestScopedFixtures[table];
    const { column, row } = requestScopedOwners[fixture.ownedBy];
    const mine = own[row];
    const theirs = other[row];

    it('shows only the workspace’s rows to a query with no filter', async () => {
      const stored = await ScopedRows.owners(database.system, table, column);
      const seen = await database.inWorkspace(own.workspace, (tx) =>
        ScopedRows.owners(tx, table, column),
      );

      expect(stored).toContain(theirs);
      expect(seen).toContain(mine);
      expect(seen).toEqual(stored.filter((owner) => owner === mine));
    });

    it('updates no row of another workspace', async () => {
      const changed = await database.inWorkspace(own.workspace, (tx) =>
        tx.execute(
          sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${sql.identifier(column)} returning ${sql.identifier(column)} as owner`,
        ),
      );

      const owners = changed.rows.map((row) => row['owner']);
      expect(owners).toContain(mine);
      expect(owners).not.toContain(theirs);
    });

    it('refuses a row for another workspace', async () => {
      const insert = database.inWorkspace(own.workspace, (tx) =>
        fixture.seed(tx, other),
      );

      await expect(insert).rejects.toMatchObject(violation);
    });
  },
);
