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
      .system.select({ image: userTable.image })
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
    it('fills an empty photo from the GitHub account they link', async () => {
      await new DrizzleLinkedAccountRepository({
        database: Stored.database(),
      }).save(Stored.linked({ provider: 'github', externalId: '583231' }));

      expect(await Stored.image()).toBe(
        'https://avatars.githubusercontent.com/u/583231?v=4&s=72',
      );
    });

    it('leaves a photo that is already set alone when the account is saved again', async () => {
      const database = Stored.database();
      const repository = new DrizzleLinkedAccountRepository({ database });
      await database.system
        .update(userTable)
        .set({ image: 'https://example.test/own.png' })
        .where(eq(userTable.id, adaId));

      await repository.save(
        Stored.linked({ provider: 'github', externalId: '583231' }),
      );
      await repository.save(
        Stored.linked({ provider: 'github', externalId: '583232' }),
      );

      expect(await Stored.image()).toBe('https://example.test/own.png');
    });

    it('leaves the photo alone for a provider with no photo to offer', async () => {
      await new DrizzleLinkedAccountRepository({
        database: Stored.database(),
      }).save(Stored.linked({ provider: 'gitlab', externalId: '5' }));

      expect(await Stored.image()).toBeNull();
    });
  },
);
