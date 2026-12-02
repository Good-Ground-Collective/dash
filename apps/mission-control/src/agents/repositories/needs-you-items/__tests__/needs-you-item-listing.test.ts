import { readFile } from 'node:fs/promises';

import { isNull, sql } from 'drizzle-orm';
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
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reportedBy = '00000000-0000-4000-8000-0000000000f1';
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
          ranAt: new Date(),
        },
      ],
      isOver: () => false,
      idleBefore: new Date(0),
    });
    const later = Date.now() + 60_000;
    await database.orm.insert(needsYouItemTable).values(
      Array.from({ length: lostCount }, (_, index) => ({
        kind: 'stopped_responding' as const,
        reportedBy,
        sessionId: `lost-${String(index)}`,
        openedAt: new Date(later + index * 1000),
      })),
    );

    const open = await needsYou.listOpen({ userId: adaId });

    expect(open.filter(({ kind }) => kind === 'major_break')).toHaveLength(1);
  });

  it('lists no objective or Jira item, even one that is still open', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    await database.orm.insert(needsYouItemTable).values({
      kind: 'orphaned_objective',
      ownerUserId: adaId,
      nodeId: 'node-1',
    });

    expect(await needsYou.listOpen({ userId: adaId })).toEqual([]);
  });

  it('lists items of both kinds opened in the same instant by descending id', async () => {
    const { database, needsYou } = GithubRecordsDatabase.required(store);
    const openedAt = new Date();
    const kinds = ['needs_input', 'stopped_responding'] as const;
    const inserted = Array.from({ length: 12 }, (_, index) => ({
      kind: kinds[index % kinds.length] ?? 'needs_input',
      reportedBy,
      sessionId: `same-instant-${String(index)}`,
      openedAt,
    }));
    await database.orm.insert(needsYouItemTable).values(inserted);

    const ids = (await needsYou.listOpen({ userId: adaId })).map(
      ({ id }) => id,
    );

    expect(ids).toHaveLength(inserted.length);
    expect(ids).toEqual(ids.toSorted((a, b) => b.localeCompare(a)));
    expect(new Set(ids).size).toBe(inserted.length);
  });
});

describe.skipIf(databaseUrl === null)(
  'migration 0054 close of leftover Needs you items',
  () => {
    it('closes open objective and Jira items, and leaves every other kind open', async () => {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      await database.orm.insert(needsYouItemTable).values([
        { kind: 'orphaned_objective', ownerUserId: adaId, nodeId: 'node-1' },
        {
          kind: 'jira_due_issue',
          ownerUserId: adaId,
          connectionId: ownedId,
          issueKey: 'ACME-1',
          issueSummary: 'Fix it',
          issueUrl: 'https://example.atlassian.net/browse/ACME-1',
          issueDueDate: '2026-12-02',
        },
        { kind: 'needs_input', reportedBy, sessionId: 'asked' },
      ]);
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
            ranAt: new Date(),
          },
        ],
        isOver: () => false,
        idleBefore: new Date(0),
      });
      const close = await readFile(
        MigrationsFolder.file('0054_close_leftover_needs_you_items.sql'),
        'utf8',
      );

      await database.orm.execute(sql.raw(close));

      const stillOpen = await database.orm
        .select({ kind: needsYouItemTable.kind })
        .from(needsYouItemTable)
        .where(isNull(needsYouItemTable.resolvedAt));
      expect(stillOpen.map(({ kind }) => kind).toSorted()).toEqual([
        'major_break',
        'needs_input',
      ]);
    });
  },
);
