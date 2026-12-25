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

import {
  acmeEpic,
  novaIdea,
} from '#src/connections/__tests__/support/jira-follow-support.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { DrizzleJiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import { connectionJiraFollowTable } from '#src/connections/repositories/jira-follows/jira-follows-table.ts';
import { DrizzleJiraSiteRepository } from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const firstSiteId = '00000000-0000-4000-8000-0000000000e1';
const secondSiteId = '00000000-0000-4000-8000-0000000000e2';

class Stored {
  static database() {
    return GithubRecordsDatabase.required(store).database;
  }

  static follows() {
    return new DrizzleJiraFollowRepository({ database: Stored.database() });
  }

  static async site(props: { connectionId: string; site: string }) {
    await new DrizzleJiraSiteRepository({ database: Stored.database() }).save({
      connectionId: props.connectionId,
      connectedBy: adaId,
      workspaceId: foundingWorkspaceId,
      site: props.site,
      email: 'dev@example.com',
      accountId: 'synthetic-account-1',
      accountName: 'Dev Example',
      sealedToken: 'v1.first',
      lastFour: 'abcd',
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_follows',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await Stored.database()
    .orm.delete(connectionTable)
    .where(eq(connectionTable.provider, 'jira'));
  await Stored.site({
    connectionId: firstSiteId,
    site: 'example-synthetic.atlassian.net',
  });
  await Stored.site({
    connectionId: secondSiteId,
    site: 'second-synthetic.atlassian.net',
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleJiraFollowRepository', () => {
  it('lists what was followed on a site in the order it was followed, and its keys', async () => {
    const follows = Stored.follows();

    await follows.follow({ connectionId: firstSiteId, work: novaIdea });
    await follows.follow({ connectionId: firstSiteId, work: acmeEpic });

    expect(await follows.list({ connectionId: firstSiteId })).toEqual([
      novaIdea,
      acmeEpic,
    ]);
    expect(await follows.keysOf({ connectionId: firstSiteId })).toEqual([
      'NOVA-1',
      'ACME-7',
    ]);
  });

  it('keeps each site’s follows apart', async () => {
    const follows = Stored.follows();

    await follows.follow({ connectionId: firstSiteId, work: novaIdea });
    await follows.follow({ connectionId: secondSiteId, work: novaIdea });
    await follows.unfollow({ connectionId: secondSiteId, key: 'NOVA-1' });

    expect(await follows.keysOf({ connectionId: firstSiteId })).toEqual([
      'NOVA-1',
    ]);
    expect(await follows.keysOf({ connectionId: secondSiteId })).toEqual([]);
  });

  it('follows a key once and keeps its latest summary and kind', async () => {
    const follows = Stored.follows();

    await follows.follow({ connectionId: firstSiteId, work: novaIdea });
    await follows.follow({
      connectionId: firstSiteId,
      work: { ...novaIdea, summary: 'Faster first run', kind: 'epic' },
    });

    expect(await follows.list({ connectionId: firstSiteId })).toEqual([
      { key: 'NOVA-1', summary: 'Faster first run', kind: 'epic' },
    ]);
  });

  it('says whether unfollowing removed anything', async () => {
    const follows = Stored.follows();
    await follows.follow({ connectionId: firstSiteId, work: novaIdea });

    expect(
      await follows.unfollow({ connectionId: firstSiteId, key: 'NOVA-1' }),
    ).toBe(true);
    expect(
      await follows.unfollow({ connectionId: firstSiteId, key: 'NOVA-1' }),
    ).toBe(false);
  });

  it('is deleted with the site’s connection', async () => {
    const follows = Stored.follows();
    await follows.follow({ connectionId: firstSiteId, work: novaIdea });

    await Stored.database()
      .orm.delete(connectionTable)
      .where(eq(connectionTable.id, firstSiteId));

    expect(
      await Stored.database()
        .orm.select()
        .from(connectionJiraFollowTable)
        .where(eq(connectionJiraFollowTable.connectionId, firstSiteId)),
    ).toEqual([]);
  });
});
