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
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reporterId = '00000000-0000-4000-8000-0000000000f1';
const lostCount = 130;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_listing',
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

describe.skipIf(databaseUrl === null)('Open Needs you items listed', () => {
  it('still lists a major break when more than 100 newer lost agents are open', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    await needsYou.replaceMajorBreaks({
      userId: adaId,
      connectionId: ownedId,
      broken: [
        {
          repository: 'acme/app',
          workflow: 'Deploy to staging',
          branch: 'main',
          runNumber: 3,
          runUrl: 'https://github.com/acme/app/actions/runs/3',
        },
      ],
      isOver: () => false,
    });
    const later = Date.now() + 60_000;
    await database.orm.insert(needsYouItemTable).values(
      Array.from({ length: lostCount }, (_, index) => ({
        kind: 'stopped_responding' as const,
        reportedBy: reporterId,
        sessionId: `lost-${String(index)}`,
        openedAt: new Date(later + index * 1000),
      })),
    );

    const open = await needsYou.listOpen({ userId: adaId });

    expect(open.filter(({ kind }) => kind === 'major_break')).toHaveLength(1);
  });
});
