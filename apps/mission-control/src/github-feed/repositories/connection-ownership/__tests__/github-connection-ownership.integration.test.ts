import { eq } from 'drizzle-orm';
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
import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleGithubConnectionOwnership } from '#src/github-feed/repositories/connection-ownership/github-connection-ownership.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Repositories {
  static current(): DrizzleGithubConnectionOwnership {
    return new DrizzleGithubConnectionOwnership({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_connection_ownership',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.reset();
  const orm = store.database.orm;
  await orm.delete(userTable).where(eq(userTable.id, graceId));
  await orm
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubConnectionOwnership',
  () => {
    it('says a connection was made by the person who made it, owned or guest', async () => {
      const ownership = Repositories.current();

      expect(
        await ownership.madeBy({ connectionId: ownedId, userId: adaId }),
      ).toBe(true);
      expect(
        await ownership.madeBy({ connectionId: guestId, userId: adaId }),
      ).toBe(true);
    });

    it('says a connection was not made by another person', async () => {
      const ownership = Repositories.current();

      expect(
        await ownership.madeBy({ connectionId: ownedId, userId: graceId }),
      ).toBe(false);
      expect(
        await ownership.madeBy({ connectionId: guestId, userId: graceId }),
      ).toBe(false);
    });
  },
);
