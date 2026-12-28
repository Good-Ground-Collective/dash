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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const reporterId = '00000000-0000-4000-8000-0000000000f2';
const strayBreak = { breakRepository: 'acme/app' };

const agentRow = {
  workspaceId: foundingWorkspaceId,
  kind: 'needs_input',
  reportedBy: reporterId,
  sessionId: 'session-1',
} as const;
const objectiveRow = {
  workspaceId: foundingWorkspaceId,
  kind: 'orphaned_objective',
  ownerUserId: adaId,
  nodeId: 'node-1',
} as const;
const jiraRow = {
  workspaceId: foundingWorkspaceId,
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
  await store?.database.system.delete(needsYouItemTable);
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
        const { system } = GithubRecordsDatabase.required(store).database;

        await expect(
          system.insert(needsYouItemTable).values(row),
        ).resolves.toBeDefined();
        await system.delete(needsYouItemTable);

        await expect(
          system.insert(needsYouItemTable).values({ ...row, ...strayBreak }),
        ).rejects.toMatchObject({
          cause: { constraint: 'needs_you_item_subject_check' },
        });
      },
    );
  },
);

describe.skipIf(databaseUrl === null)(
  'The needs_you_item workspace column',
  () => {
    it('refuses an item with no workspace', async () => {
      const { system } = GithubRecordsDatabase.required(store).database;

      await expect(
        system.execute(
          sql`insert into ${needsYouItemTable} (kind, reported_by, session_id) values ('needs_input', ${reporterId}, 'session-1')`,
        ),
      ).rejects.toMatchObject({
        cause: { code: '23502', column: 'workspace_id' },
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'migration 0054 close of leftover Needs you items',
  () => {
    it('closes open objective and Jira items, and leaves every other kind open', async () => {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      await database.system.insert(needsYouItemTable).values([
        {
          workspaceId: foundingWorkspaceId,
          kind: 'orphaned_objective',
          ownerUserId: adaId,
          nodeId: 'node-1',
        },
        {
          workspaceId: foundingWorkspaceId,
          kind: 'jira_due_issue',
          ownerUserId: adaId,
          connectionId: ownedId,
          issueKey: 'ACME-1',
          issueSummary: 'Fix it',
          issueUrl: 'https://example.atlassian.net/browse/ACME-1',
          issueDueDate: '2026-12-02',
        },
        {
          workspaceId: foundingWorkspaceId,
          kind: 'needs_input',
          reportedBy: reporterId,
          sessionId: 'asked',
        },
      ]);
      await needsYou.replaceMajorBreaks({
        workspaceId: foundingWorkspaceId,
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

      await database.system.execute(sql.raw(close));

      const stillOpen = await database.system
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
