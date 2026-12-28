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
  fixedNow,
  GithubFeedFixtures,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { DrizzleGithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Repositories {
  static current(): DrizzleGithubConnectionWorkspaces {
    return new DrizzleGithubConnectionWorkspaces({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_connection_workspaces',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addGrace();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubConnectionWorkspaces',
  () => {
    it('says a connection of the workspace is in it, owned or guest, whoever made it', async () => {
      const graces =
        await GithubRecordsDatabase.required(store).addGracesConnection();
      const connectionWorkspaces = Repositories.current();

      for (const connectionId of [ownedId, guestId, graces]) {
        expect(
          await connectionWorkspaces.inWorkspace({
            connectionId,
            workspaceId: foundingWorkspaceId,
          }),
        ).toBe(true);
      }
    });

    it('says a connection is not in another workspace', async () => {
      const elsewhere = await GithubRecordsDatabase.required(
        store,
      ).addGracesConnection({ elsewhere: true });
      const connectionWorkspaces = Repositories.current();

      expect(
        await connectionWorkspaces.inWorkspace({
          connectionId: ownedId,
          workspaceId: graceWorkspaceId,
        }),
      ).toBe(false);
      expect(
        await connectionWorkspaces.inWorkspace({
          connectionId: elsewhere,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(false);
    });

    it('says a workspace holds a pull request of its suspended connection, and no other workspace does', async () => {
      const { database, writer } = GithubRecordsDatabase.required(store);
      await writer.replace({
        workspaceId: foundingWorkspaceId,
        connectionId: ownedId,
        viewerLogin: 'ada',
        records: ActivityRecords.from({
          activity: GithubFeedFixtures.activity(),
          viewerLogin: 'ada',
        }),
        releaseReads: [],
        truncated: false,
        syncedAt: fixedNow,
      });
      await database.system.update(connectionTable).set({ suspended: true });
      const holds = (workspaceId: string, nodeId: string) =>
        Repositories.current().holdsPullRequest({ workspaceId, nodeId });

      await expect(holds(foundingWorkspaceId, 'PR_1')).resolves.toBe(true);
      await expect(holds(graceWorkspaceId, 'PR_1')).resolves.toBe(false);
      await expect(holds(foundingWorkspaceId, 'PR_unread')).resolves.toBe(
        false,
      );
    });
  },
);
