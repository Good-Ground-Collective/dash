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
import { childRowTables } from '#src/workspaces/__tests__/support/child-rows/child-row-tables.ts';
import { SeededChildRows } from '#src/workspaces/__tests__/support/child-rows/seeded-child-rows.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const refused = {
  cause: {
    message: expect.stringContaining(
      'new row violates row-level security policy',
    ),
  },
};
let database: PostgresDatabase;

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_child_row_security',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await SeededChildRows.seed(database);
  }
});

afterAll(async () => {
  if (databaseUrl !== null) {
    await database.close();
  }
});

describe.skipIf(databaseUrl === null).each(childRowTables)(
  '$name row security',
  (table) => {
    const own = SeededChildRows.OWN[table.parent];
    const other = SeededChildRows.OTHER[table.parent];
    const spare = SeededChildRows.SPARE[table.parent];

    it('shows only the workspace’s rows', async () => {
      const seen = await database.inWorkspace(foundingWorkspaceId, (tx) =>
        table.seen(tx),
      );

      expect(seen).toEqual([own]);
    });

    it('changes no row of another workspace', async () => {
      const changed = await database.inWorkspace(foundingWorkspaceId, (tx) =>
        table.rewrite(tx, other),
      );

      expect(changed).toEqual([]);
    });

    it('refuses a new row under another workspace’s parent', async () => {
      const insert = database.inWorkspace(foundingWorkspaceId, (tx) =>
        table.add(tx, spare),
      );

      await expect(insert).rejects.toMatchObject(refused);
      expect(await table.seen(database.system)).toEqual([own, other]);
    });

    it('refuses to move a row under another workspace’s parent', async () => {
      const move = database.inWorkspace(foundingWorkspaceId, (tx) =>
        table.move(tx, spare),
      );

      await expect(move).rejects.toMatchObject(refused);
    });
  },
);
