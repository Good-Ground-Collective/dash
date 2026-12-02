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
