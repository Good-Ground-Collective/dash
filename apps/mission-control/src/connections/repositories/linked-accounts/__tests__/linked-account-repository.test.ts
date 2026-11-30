import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static database() {
    return GithubRecordsDatabase.required(store).database;
  }

  static linked(props: { provider: string; externalId: string }) {
    return {
      userId: adaId,
      account: {
        provider: props.provider,
        externalId: props.externalId,
        url: 'https://github.com/ada',
        login: 'ada',
        kind: 'user' as const,
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    };
  }

  static async image(): Promise<string | null> {
    const [row] = await Stored.database()
      .orm.select({ image: userTable.image })
      .from(userTable)
      .where(eq(userTable.id, adaId));
    return row?.image ?? null;
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_linked_accounts',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleLinkedAccountRepository photo',
  () => {
    it('sets the person’s photo from the GitHub account they link, and keeps it current', async () => {
      const repository = new DrizzleLinkedAccountRepository({
        database: Stored.database(),
      });

      await repository.save(
        Stored.linked({ provider: 'github', externalId: '583231' }),
      );
      expect(await Stored.image()).toBe(
        'https://avatars.githubusercontent.com/u/583231?v=4&s=72',
      );

      await repository.save(
        Stored.linked({ provider: 'github', externalId: '583232' }),
      );
      expect(await Stored.image()).toBe(
        'https://avatars.githubusercontent.com/u/583232?v=4&s=72',
      );
    });

    it('leaves the photo alone for a provider with no photo to offer', async () => {
      await new DrizzleLinkedAccountRepository({
        database: Stored.database(),
      }).save(Stored.linked({ provider: 'gitlab', externalId: '5' }));

      expect(await Stored.image()).toBeNull();
    });

    it('backfills the photo of people who linked GitHub before it was kept', async () => {
      const database = Stored.database();
      await new DrizzleLinkedAccountRepository({ database }).save(
        Stored.linked({ provider: 'github', externalId: '583231' }),
      );
      await database.orm
        .update(userTable)
        .set({ image: null })
        .where(eq(userTable.id, adaId));
      const backfill = await readFile(
        fileURLToPath(
          new URL(
            '../../../../../drizzle/0038_backfill_user_image.sql',
            import.meta.url,
          ),
        ),
        'utf8',
      );

      await database.orm.execute(sql.raw(backfill));

      expect(await Stored.image()).toBe(
        'https://avatars.githubusercontent.com/u/583231?v=4&s=72',
      );
    });
  },
);
