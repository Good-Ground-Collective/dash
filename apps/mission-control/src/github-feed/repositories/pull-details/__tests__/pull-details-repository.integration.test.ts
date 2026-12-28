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

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  graceId,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzlePullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const adaAsks = {
  workspaceId: foundingWorkspaceId,
  userId: adaId,
  nodeId: 'PR_1',
};
let store: GithubRecordsDatabase | undefined;

class Pulls {
  static repository(): DrizzlePullDetailsRepository {
    return new DrizzlePullDetailsRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async reviewed(userId: string) {
    return Pulls.repository().reviewTargetFor({
      workspaceId: foundingWorkspaceId,
      userId,
      nodeId: 'PR_1',
    });
  }

  static async read(props: {
    connectionId: string;
    workspaceId?: string;
    activity?: ReturnType<typeof GithubFeedFixtures.activity>;
    syncedAt?: Date;
  }): Promise<void> {
    await GithubRecordsDatabase.required(store).writer.replace({
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      connectionId: props.connectionId,
      viewerLogin: 'ada',
      records: ActivityRecords.from({
        activity: props.activity ?? GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
      releaseReads: [],
      truncated: false,
      syncedAt: props.syncedAt ?? fixedNow,
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_pull_details',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzlePullDetailsRepository', () => {
  it('finds the repository, number and installation of a pull request an owned connection reads', async () => {
    await Pulls.read({ connectionId: ownedId });

    await expect(
      Pulls.repository().pullRequestFor({
        workspaceId: foundingWorkspaceId,
        userId: adaId,
        nodeId: 'PR_2',
      }),
    ).resolves.toEqual({
      connectionId: ownedId,
      kind: 'owned',
      installationId: '42',
      repository: 'acme/app',
      number: 2,
      title: 'Change 2',
      headSha: 'sha2',
    });
  });

  it('finds a pull request only a guest connection reads', async () => {
    await Pulls.read({ connectionId: guestId });

    await expect(Pulls.repository().pullRequestFor(adaAsks)).resolves.toEqual({
      connectionId: guestId,
      kind: 'guest',
      installationId: null,
      repository: 'acme/app',
      number: 1,
      title: 'Change 1',
      headSha: 'sha1',
    });
  });

  it('prefers the owned connection when both read the pull request', async () => {
    await Pulls.read({ connectionId: guestId });
    await Pulls.read({ connectionId: ownedId });

    await expect(
      Pulls.repository().pullRequestFor(adaAsks),
    ).resolves.toMatchObject({ connectionId: ownedId, kind: 'owned' });
  });

  it('falls back to the guest connection when the owned one is suspended', async () => {
    await Pulls.read({ connectionId: guestId });
    await Pulls.read({ connectionId: ownedId });
    await GithubRecordsDatabase.required(store)
      .database.system.update(connectionTable)
      .set({ suspended: true })
      .where(eq(connectionTable.id, ownedId));

    await expect(
      Pulls.repository().pullRequestFor(adaAsks),
    ).resolves.toMatchObject({ connectionId: guestId, kind: 'guest' });
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository review targets',
  () => {
    it('adds the head commit, author and state to the owned connection that reads the pull request', async () => {
      await Pulls.read({ connectionId: guestId });
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().reviewTargetFor(adaAsks),
      ).resolves.toEqual({
        connectionId: ownedId,
        kind: 'owned',
        installationId: '42',
        repository: 'acme/app',
        number: 1,
        title: 'Change 1',
        nodeId: 'PR_1',
        connectedBy: adaId,
        headSha: 'sha1',
        author: 'grace',
        state: 'open',
      });
    });

    it('finds nothing for a workspace whose connections did not read the pull request', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().reviewTargetFor({
          workspaceId: graceWorkspaceId,
          userId: graceId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository misses',
  () => {
    it('finds nothing for a workspace whose connections did not read the pull request', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().pullRequestFor({
          workspaceId: graceWorkspaceId,
          userId: graceId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });

    it('finds nothing for an id no stored pull request has', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().pullRequestFor({
          workspaceId: foundingWorkspaceId,
          userId: adaId,
          nodeId: 'PR_999',
        }),
      ).resolves.toBeNull();
    });

    it('finds nothing for a pull request whose repository row is missing', async () => {
      const activity = GithubFeedFixtures.activity();
      await Pulls.read({
        connectionId: ownedId,
        activity: { ...activity, repositories: [] },
      });

      await expect(
        Pulls.repository().pullRequestFor(adaAsks),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository across a workspace',
  () => {
    beforeEach(async () => {
      await store?.addGrace();
    });

    it('finds a pull request only a connection somebody else made reads, and hides it from other workspaces', async () => {
      const graces =
        await GithubRecordsDatabase.required(store).addGracesConnection();
      await Pulls.read({ connectionId: graces });

      await expect(Pulls.reviewed(adaId)).resolves.toMatchObject({
        connectionId: graces,
        connectedBy: graceId,
      });
      await expect(
        Pulls.repository().pullRequestFor({
          workspaceId: graceWorkspaceId,
          userId: graceId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });

    it('does not find a pull request only another workspace’s connection reads', async () => {
      const elsewhere = await GithubRecordsDatabase.required(
        store,
      ).addGracesConnection({ installationId: '77', elsewhere: true });
      await Pulls.read({
        connectionId: elsewhere,
        workspaceId: graceWorkspaceId,
      });

      await expect(Pulls.reviewed(graceId)).resolves.toBeNull();
      await expect(
        Pulls.repository().pullRequestFor(adaAsks),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository review target order',
  () => {
    beforeEach(async () => {
      await store?.addGrace();
    });

    it('reviews through the reader’s own connection before an owned one somebody else made', async () => {
      const graces =
        await GithubRecordsDatabase.required(store).addGracesConnection();
      await Pulls.read({ connectionId: ownedId });
      await Pulls.read({ connectionId: graces });

      await expect(Pulls.reviewed(graceId)).resolves.toMatchObject({
        connectionId: graces,
      });
      await expect(Pulls.reviewed(adaId)).resolves.toMatchObject({
        connectionId: ownedId,
      });
      await expect(
        Pulls.repository().pullRequestFor(adaAsks),
      ).resolves.toMatchObject({ connectionId: ownedId });
    });

    it('reviews through an owned connection before a later read guest one, and otherwise the latest read', async () => {
      const database = GithubRecordsDatabase.required(store);
      const older = await database.addGracesConnection();
      const newer = await database.addGracesConnection();
      const later = new Date(fixedNow.getTime() + 60_000);
      await Pulls.read({ connectionId: older });
      await Pulls.read({ connectionId: newer, syncedAt: later });
      const reader = '00000000-0000-4000-8000-0000000000ff';

      await expect(Pulls.reviewed(reader)).resolves.toMatchObject({
        connectionId: newer,
      });

      await Pulls.read({ connectionId: ownedId });
      await expect(Pulls.reviewed(reader)).resolves.toMatchObject({
        connectionId: ownedId,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository details order',
  () => {
    beforeEach(async () => {
      await store?.addGrace();
    });

    it('reads through the reader’s own connection before a later read by a colleague, falling back to theirs when it is suspended', async () => {
      const database = GithubRecordsDatabase.required(store);
      const colleagues = await database.addGracesConnection();
      await Pulls.read({ connectionId: guestId });
      await Pulls.read({
        connectionId: colleagues,
        syncedAt: new Date(fixedNow.getTime() + 60_000),
      });

      await expect(
        Pulls.repository().pullRequestFor(adaAsks),
      ).resolves.toMatchObject({ connectionId: guestId });

      await database.database.system
        .update(connectionTable)
        .set({ suspended: true })
        .where(eq(connectionTable.id, guestId));
      await expect(
        Pulls.repository().pullRequestFor(adaAsks),
      ).resolves.toMatchObject({ connectionId: colleagues });
    });
  },
);
