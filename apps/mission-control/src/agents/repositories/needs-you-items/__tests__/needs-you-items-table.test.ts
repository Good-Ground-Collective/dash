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

const reporterId = '00000000-0000-4000-8000-0000000000f2';
const strayBreak = { breakRepository: 'acme/app' };

const agentRow = {
  kind: 'needs_input',
  reportedBy: reporterId,
  sessionId: 'session-1',
} as const;
const objectiveRow = {
  kind: 'orphaned_objective',
  ownerUserId: adaId,
  nodeId: 'node-1',
} as const;
const jiraRow = {
  kind: 'jira_due_issue',
  ownerUserId: adaId,
  connectionId: ownedId,
  issueKey: 'ACME-1',
  issueSummary: 'Fix it',
  issueUrl: 'https://example.atlassian.net/browse/ACME-1',
  issueDueDate: '2026-12-02',
} as const;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_subject_check',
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

describe.skipIf(databaseUrl === null)(
  'The needs_you_item subject check',
  () => {
    it.each([
      ['an agent', agentRow],
      ['an objective', objectiveRow],
      ['a Jira issue', jiraRow],
    ])(
      'accepts %s row and refuses it with a break column set',
      async (_kind, row) => {
        const { orm } = GithubRecordsDatabase.required(store).database;

        await expect(
          orm.insert(needsYouItemTable).values(row),
        ).resolves.toBeDefined();
        await orm.delete(needsYouItemTable);

        await expect(
          orm.insert(needsYouItemTable).values({ ...row, ...strayBreak }),
        ).rejects.toMatchObject({
          cause: { constraint: 'needs_you_item_subject_check' },
        });
      },
    );
  },
);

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
        { kind: 'needs_input', reportedBy: reporterId, sessionId: 'asked' },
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
