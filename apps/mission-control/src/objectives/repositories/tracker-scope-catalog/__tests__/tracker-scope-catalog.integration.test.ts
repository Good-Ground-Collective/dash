import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionRepositoryTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import { ObjectiveRecordsDatabase } from '#src/objectives/__tests__/support/objective-records-database.ts';
import {
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackerScopes } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import { DrizzleTrackerScopeCatalog } from '#src/objectives/repositories/tracker-scope-catalog/tracker-scope-catalog.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const jiraId = '10000000-0000-4000-8000-0000000000c4';

let store: ObjectiveRecordsDatabase;

class Stored {
  static async describe(workspaceId: string, keys: string[]) {
    const { database } = ObjectiveRecordsDatabase.required(store);
    const coverage = await new DrizzleTrackerScopeCatalog({
      database,
    }).describe({
      workspaceId,
      scopes: keys.flatMap((key) => TrackerScopes.parse(key) ?? []),
    });
    return Object.fromEntries(coverage);
  }

  /** Two followed Acme Projects and one of its repositories, and a Jira site. */
  static async seed(): Promise<void> {
    const { database } = ObjectiveRecordsDatabase.required(store);
    await database.system.insert(connectionGithubProjectFollowTable).values(
      ['PVT_1', 'PVT_2'].map((projectId, number) => ({
        connectionId: ownedId,
        projectId,
        number,
        title: projectId,
        owner: 'Acme',
      })),
    );
    await database.system.insert(connectionRepositoryTable).values({
      connectionId: ownedId,
      externalId: 'R1',
      fullName: 'Acme/app',
      url: 'https://github.com/Acme/app',
      defaultBranch: 'main',
      archived: false,
    });
    await store.addJiraSite({ id: jiraId });
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  store = await ObjectiveRecordsDatabase.open({
    serverUrl: databaseUrl,
    name: 'dash_test_tracker_scope_catalog',
  });
});

beforeEach(async () => {
  if (databaseUrl === null) {
    return;
  }
  await store.reset();
  await Stored.seed();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleTrackerScopeCatalog', () => {
  const keys = ['github:acme', 'jira:acme.atlassian.net/DL'];

  it('counts an organization’s Projects and repositories and finds a space’s site', async () => {
    expect(await Stored.describe(foundingWorkspaceId, keys)).toEqual({
      'github:acme': {
        title: 'Acme',
        projectCount: 2,
        repositoryCount: 1,
        connectionIds: [ownedId],
      },
      'jira:acme.atlassian.net/DL': {
        title: 'DL',
        projectCount: 0,
        repositoryCount: 0,
        connectionIds: [jiraId],
      },
    });
  });

  it('covers nothing through another workspace’s connections', async () => {
    const coverage = await Stored.describe(otherWorkspaceId, keys);

    expect(Object.values(coverage)).toEqual([
      expect.objectContaining({ connectionIds: [], repositoryCount: 0 }),
      expect.objectContaining({ connectionIds: [] }),
    ]);
  });
});
