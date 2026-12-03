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
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleReviewBotRepository } from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Repositories {
  static current(): DrizzleReviewBotRepository {
    return new DrizzleReviewBotRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_review_bots',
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

describe.skipIf(databaseUrl === null)('DrizzleReviewBotRepository', () => {
  it('lists only the connections that saved a list, empty lists included', async () => {
    const bots = Repositories.current();
    await bots.replace({ connectionId: ownedId, logins: [] });

    const lists = await bots.listsFor({ connectionIds: [ownedId, guestId] });

    expect(lists).toEqual(new Map([[ownedId, []]]));
  });

  it('replaces the whole list of a connection', async () => {
    const bots = Repositories.current();
    await bots.replace({
      connectionId: ownedId,
      logins: ['acme-review-bot', 'octo-review-bot'],
    });

    await bots.replace({ connectionId: ownedId, logins: ['octo-review-bot'] });

    expect(await bots.listsFor({ connectionIds: [ownedId] })).toEqual(
      new Map([[ownedId, ['octo-review-bot']]]),
    );
  });

  it('answers no lists for no connections', async () => {
    expect(
      await Repositories.current().listsFor({ connectionIds: [] }),
    ).toEqual(new Map());
  });

  it('says a connection was made by the person who made it, owned or guest', async () => {
    const bots = Repositories.current();

    expect(await bots.madeBy({ connectionId: ownedId, userId: adaId })).toBe(
      true,
    );
    expect(await bots.madeBy({ connectionId: guestId, userId: adaId })).toBe(
      true,
    );
    expect(await bots.madeBy({ connectionId: ownedId, userId: graceId })).toBe(
      false,
    );
  });

  it('drops the list with its connection', async () => {
    const bots = Repositories.current();
    await bots.replace({ connectionId: guestId, logins: ['acme-review-bot'] });

    await GithubRecordsDatabase.required(store)
      .database.orm.delete(connectionTable)
      .where(eq(connectionTable.id, guestId));

    expect(await bots.listsFor({ connectionIds: [guestId] })).toEqual(
      new Map(),
    );
  });
});
