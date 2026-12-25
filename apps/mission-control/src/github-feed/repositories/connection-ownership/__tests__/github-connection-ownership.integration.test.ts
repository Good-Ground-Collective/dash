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
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzleGithubConnectionOwnership } from '#src/github-feed/repositories/connection-ownership/github-connection-ownership.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Repositories {
  static current(): DrizzleGithubConnectionOwnership {
    return new DrizzleGithubConnectionOwnership({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_connection_ownership',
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
  'DrizzleGithubConnectionOwnership',
  () => {
    it('says a connection of the workspace is in it, owned or guest, whoever made it', async () => {
      const graces =
        await GithubRecordsDatabase.required(store).addGracesConnection();
      const ownership = Repositories.current();

      for (const connectionId of [ownedId, guestId, graces]) {
        expect(
          await ownership.inWorkspace({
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
      const ownership = Repositories.current();

      expect(
        await ownership.inWorkspace({
          connectionId: ownedId,
          workspaceId: graceWorkspaceId,
        }),
      ).toBe(false);
      expect(
        await ownership.inWorkspace({
          connectionId: elsewhere,
          workspaceId: foundingWorkspaceId,
        }),
      ).toBe(false);
    });
  },
);
