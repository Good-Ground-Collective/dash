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
import { requestScopedFixtures } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixtures.ts';
import { RequestScopedOwners } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-owners.ts';
import { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

const databaseUrl = inject('databaseUrl');
const { OWN: own, OTHER: other } = RequestScopedOwners;
let database: PostgresDatabase;

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_request_scoped_row_security',
    });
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
    const fixture = requestScopedFixtures[name];

    beforeEach(async () => {
      await RequestScopedOwners.seed(database);
      await fixture.seed(database.system, own);
      await fixture.seed(database.system, other);
    });

    it('shows only the workspace’s rows', async () => {
      const seen = await database.inWorkspace(own.workspaceId, (tx) =>
        fixture.seen(tx),
      );

      expect(seen).toEqual([fixture.key(own)]);
      expect(await fixture.seen(database.system)).toEqual([
        fixture.key(own),
        fixture.key(other),
      ]);
    });

    it('changes the workspace’s row and none of another’s', async () => {
      const [mine, theirs] = await database.inWorkspace(
        own.workspaceId,
        async (tx) => [
          await fixture.rewrite(tx, fixture.key(own)),
          await fixture.rewrite(tx, fixture.key(other)),
        ],
      );

      expect(mine).toHaveLength(1);
      expect(theirs).toEqual([]);
    });
  },
);
