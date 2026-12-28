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

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type {
  DatabaseExecutor,
  PostgresDatabase,
} from '#src/platform/services/database/database.ts';
import { requestScopedRows } from '#src/workspaces/__tests__/support/request-scoped-rows/request-scoped-rows.ts';
import type { ScopedTableRows } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-table-rows.ts';
import { SeededScopedParents } from '#src/workspaces/__tests__/support/request-scoped-rows/seeded-scoped-parents.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = SeededScopedParents;
const refused = {
  cause: {
    message: expect.stringContaining(
      'new row violates row-level security policy',
    ),
  },
};
let database: PostgresDatabase;

class ScopedRows {
  /** Each workspace's row, stored as the owner. A table of seeded parents holds them already. */
  static async seed(rows: ScopedTableRows): Promise<void> {
    await SeededScopedParents.seed(database);
    await database.system.delete(rows.table);
    await database.system
      .insert(rows.table)
      .values([rows.row(own), rows.row(other)]);
  }

  static async owners(
    executor: DatabaseExecutor,
    rows: ScopedTableRows,
  ): Promise<unknown[]> {
    const seen = await executor.select({ owner: rows.owner }).from(rows.table);
    return seen.map(({ owner }) => owner);
  }

  static othersAsStored(rows: ScopedTableRows) {
    return database.system
      .select()
      .from(rows.table)
      .where(eq(rows.owner, rows.ownerOf(other)));
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_request_scoped_tables',
    });
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await database.close();
  }
});

describe.skipIf(databaseUrl === null)('request-scoped work', () => {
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
});

describe.skipIf(databaseUrl === null).each(requestScopedTables)(
  '%s row security',
  (name) => {
    const rows: ScopedTableRows = requestScopedRows[name];

    beforeEach(async () => {
      await ScopedRows.seed(rows);
    });

    it('shows only the workspace’s rows to a query with no filter', async () => {
      const seen = await database.inWorkspace(own.workspaceId, (tx) =>
        ScopedRows.owners(tx, rows),
      );

      expect(seen).toEqual([rows.ownerOf(own)]);
      expect(await ScopedRows.owners(database.system, rows)).toHaveLength(2);
    });

    it('changes no row of another workspace', async () => {
      const before = await ScopedRows.othersAsStored(rows);

      const changed = await database.inWorkspace(own.workspaceId, (tx) =>
        tx.update(rows.table).set(rows.change).returning(),
      );

      expect(changed).toHaveLength(1);
      expect(await ScopedRows.othersAsStored(rows)).toEqual(before);
    });

    it('refuses a new row for another workspace', async () => {
      const insert = database.inWorkspace(own.workspaceId, (tx) =>
        tx.insert(rows.table).values(rows.row(other)),
      );

      await expect(insert).rejects.toMatchObject(refused);
    });
  },
);
