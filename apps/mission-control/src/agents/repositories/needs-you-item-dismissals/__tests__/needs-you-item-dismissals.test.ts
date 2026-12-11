import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reportedBy = '00000000-0000-4000-8000-0000000000f1';

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_dismissals',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.database.orm.delete(needsYouItemTable);
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('Needs you items dismissed', () => {
  it('leaves out a request the person dismissed and lists it to everyone else', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const [row] = await database.orm
      .insert(needsYouItemTable)
      .values({ kind: 'needs_input', reportedBy, sessionId: 'asking' })
      .returning();

    const fresh = await needsYou.dismissFor({
      id: row?.id ?? '',
      userId: adaId,
    });
    const again = await needsYou.dismissFor({
      id: row?.id ?? '',
      userId: adaId,
    });

    expect([fresh, again]).toEqual([true, false]);
    expect(await needsYou.listOpen({ userId: adaId })).toEqual([]);
    expect(await needsYou.listOpen({ userId: graceId })).toMatchObject([
      { id: row?.id, resolvedAt: null },
    ]);
  });
});
