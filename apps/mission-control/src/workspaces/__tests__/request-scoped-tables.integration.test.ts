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
import { githubFeedFixtures } from '#src/workspaces/__tests__/support/request-scoped/github-feed-fixtures.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { taskFixtures } from '#src/workspaces/__tests__/support/request-scoped/task-fixtures.ts';
import { TwoSeededWorkspaces } from '#src/workspaces/__tests__/support/request-scoped/two-seeded-workspaces.ts';
import {
  type RequestScopedTable,
  requestScopedTables,
} from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const fixtures = {
  ...taskFixtures,
  ...githubFeedFixtures,
} satisfies Record<RequestScopedTable, RequestScopedFixture>;
const ownWorkspace = TwoSeededWorkspaces.OWN;
const otherWorkspace = TwoSeededWorkspaces.OTHER;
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
    await TwoSeededWorkspaces.seed(database);
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await database.close();
  }
});

describe.skipIf(databaseUrl === null)('a workspace’s work', () => {
  it('runs as a role that row-level security applies to', async () => {
    const role = await database.inWorkspace(ownWorkspace.workspaceId, (tx) =>
      tx.execute(
        sql`select current_user as name, rolsuper, rolbypassrls from pg_roles where rolname = current_user`,
      ),
    );

    expect(role.rows).toEqual([
      { name: 'mission_control_app', rolsuper: false, rolbypassrls: false },
    ]);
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
  (name) => {
    const fixture: RequestScopedFixture = fixtures[name];
    const { table, change } = fixture;

    async function seedBoth() {
      const [own] = await database.system
        .insert(table)
        .values(fixture.row(ownWorkspace))
        .returning();
      const [other] = await database.system
        .insert(table)
        .values(fixture.row(otherWorkspace))
        .returning();
      return { own, other };
    }

    it('shows only the workspace’s rows to a query with no filter', async () => {
      const { own } = await seedBoth();

      const seen = await database.inWorkspace(ownWorkspace.workspaceId, (tx) =>
        tx.select().from(table),
      );

      expect(seen).toEqual([own]);
    });

    it('changes no row of another workspace', async () => {
      const { other } = await seedBoth();

      const changed = await database.inWorkspace(
        ownWorkspace.workspaceId,
        (tx) => tx.update(table).set(change).returning(),
      );

      expect(changed).toEqual([expect.objectContaining(change)]);
      const stored = await database.system.select().from(table);
      expect(stored).toHaveLength(2);
      expect(stored).toContainEqual(other);
    });

    it('refuses a new row for another workspace', async () => {
      const insert = database.inWorkspace(ownWorkspace.workspaceId, (tx) =>
        tx.insert(table).values(fixture.row(otherWorkspace)),
      );

      await expect(insert).rejects.toMatchObject({
        cause: {
          message: expect.stringContaining(
            'new row violates row-level security policy',
          ),
        },
      });
    });

    it('shows the restricted role no row when its transaction names no workspace', async () => {
      await seedBoth();
      await database.inWorkspace(ownWorkspace.workspaceId, (tx) =>
        tx.select().from(table),
      );

      const seen = await database.system.transaction(async (tx) => {
        await tx.execute(sql`set local role mission_control_app`);
        return tx.select().from(table);
      });

      expect(seen).toEqual([]);
    });
  },
);
