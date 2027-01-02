import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { ConnectedJiraRequesterAccounts } from '#src/connections/repositories/jira-requester-accounts/jira-requester-accounts.ts';
import { DrizzleJiraSiteRepository } from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import {
  adaId,
  graceId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
const site = 'acme.atlassian.net';

let store: GithubRecordsDatabase;

beforeAll(async () => {
  if (databaseUrl === null) return;
  store = await GithubRecordsDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_jira_requesters',
  });
}, 60_000);

afterAll(async () => {
  if (databaseUrl === null) return;
  await store.close();
});

class Connected {
  static accountIdOf(changes: {
    workspaceId?: string;
    userId?: string;
    site?: string;
  }) {
    return new ConnectedJiraRequesterAccounts({
      database: store.database,
    }).accountIdOf({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
      site,
      ...changes,
    });
  }

  static async add(props: {
    connectedBy: string;
    email: string;
    accountId: string;
  }) {
    await new DrizzleJiraSiteRepository({ database: store.database }).save({
      connectionId: crypto.randomUUID(),
      workspaceId: foundingWorkspaceId,
      site,
      accountName: 'Dev Example',
      sealedToken: 'v1.sealed',
      lastFour: 'abcd',
      ...props,
    });
  }
}

describe.skipIf(databaseUrl === null)('ConnectedJiraRequesterAccounts', () => {
  beforeEach(async () => {
    await store.reset();
    await Connected.add({
      connectedBy: adaId,
      email: 'ada@example.com',
      accountId: 'account-ada',
    });
  });

  it('answers the account of the person’s own connection to the site', async () => {
    await expect(Connected.accountIdOf({})).resolves.toBe('account-ada');
  });

  it('answers the oldest of several connections of the person', async () => {
    await Connected.add({
      connectedBy: adaId,
      email: 'second@example.com',
      accountId: 'account-second',
    });

    await expect(Connected.accountIdOf({})).resolves.toBe('account-ada');
  });

  it.each([
    ['another member', { userId: graceId }],
    ['another site', { site: 'other.atlassian.net' }],
    ['another workspace', { workspaceId: otherWorkspaceId }],
  ])('answers none for %s', async (_, changes) => {
    await expect(Connected.accountIdOf(changes)).resolves.toBeNull();
  });
});
