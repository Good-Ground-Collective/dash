import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import {
  requestScopedTableRows,
  SeededRequestScopedRows,
} from '#src/workspaces/__tests__/support/request-scoped/request-scoped-table-rows.ts';
import { TwoWorkspaces } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = TwoWorkspaces;
let database: PostgresDatabase;

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_request_scoped_tables',
    });
    await database.system.execute(
      'truncate workspace, "user" restart identity cascade',
    );
    await SeededRequestScopedRows.seed(database);
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await database.close();
  }
});

describe.skipIf(databaseUrl === null)('request-scoped tables', () => {
  it('run a workspace’s work as a role that row-level security applies to', async () => {
    const role = await database.inWorkspace(own.workspace, (tx) =>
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
    const { column, ownerOf } = requestScopedTableRows[name];
    const table = sql.identifier(name);
    const owner = sql.identifier(column);

    it('shows a query with no filter only the workspace’s rows', async () => {
      const seen = await database.inWorkspace(own.workspace, (tx) =>
        tx.execute(sql`select ${owner} as owner from ${table}`),
      );

      expect(seen.rows).toEqual([{ owner: ownerOf(own) }]);
    });

    it('changes no row of another workspace', async () => {
      const named = await database.inWorkspace(own.workspace, (tx) =>
        tx.execute(
          sql`update ${table} set ${owner} = ${owner} where ${owner} = ${ownerOf(other)} returning ${owner} as owner`,
        ),
      );
      const unfiltered = await database.inWorkspace(own.workspace, (tx) =>
        tx.execute(
          sql`update ${table} set ${owner} = ${owner} returning ${owner} as owner`,
        ),
      );

      expect(named.rows).toEqual([]);
      expect(unfiltered.rows).toEqual([{ owner: ownerOf(own) }]);
      const stored = await database.system.execute(
        sql`select ${owner} as owner from ${table} order by 1`,
      );
      expect(stored.rows).toEqual(
        [ownerOf(own), ownerOf(other)]
          .sort()
          .map((value) => ({ owner: value })),
      );
    });
  },
);
