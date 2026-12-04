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
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { DrizzlePullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Pulls {
  static repository(): DrizzlePullDetailsRepository {
    return new DrizzlePullDetailsRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }

  static async read(props: {
    connectionId: string;
    activity?: ReturnType<typeof GithubFeedFixtures.activity>;
  }): Promise<void> {
    await GithubRecordsDatabase.required(store).writer.replace({
      connectionId: props.connectionId,
      viewerLogin: 'ada',
      records: ActivityRecords.from({
        activity: props.activity ?? GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
      releaseReads: [],
      truncated: false,
      syncedAt: fixedNow,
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
      Pulls.repository().pullRequestFor({ connectedBy: adaId, nodeId: 'PR_2' }),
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

    await expect(
      Pulls.repository().pullRequestFor({ connectedBy: adaId, nodeId: 'PR_1' }),
    ).resolves.toEqual({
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
      Pulls.repository().pullRequestFor({ connectedBy: adaId, nodeId: 'PR_1' }),
    ).resolves.toMatchObject({ connectionId: ownedId, kind: 'owned' });
  });

  it('falls back to the guest connection when the owned one is suspended', async () => {
    await Pulls.read({ connectionId: guestId });
    await Pulls.read({ connectionId: ownedId });
    await GithubRecordsDatabase.required(store)
      .database.orm.update(connectionTable)
      .set({ suspended: true })
      .where(eq(connectionTable.id, ownedId));

    await expect(
      Pulls.repository().pullRequestFor({ connectedBy: adaId, nodeId: 'PR_1' }),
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
        Pulls.repository().reviewTargetFor({
          connectedBy: adaId,
          nodeId: 'PR_1',
        }),
      ).resolves.toEqual({
        connectionId: ownedId,
        kind: 'owned',
        installationId: '42',
        repository: 'acme/app',
        number: 1,
        title: 'Change 1',
        nodeId: 'PR_1',
        headSha: 'sha1',
        author: 'grace',
        state: 'open',
      });
    });

    it('finds nothing for a person who made no connection that read the pull request', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().reviewTargetFor({
          connectedBy: graceId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePullDetailsRepository misses',
  () => {
    it('finds nothing for a person who made no connection that read the pull request', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().pullRequestFor({
          connectedBy: graceId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });

    it('finds nothing for an id no stored pull request has', async () => {
      await Pulls.read({ connectionId: ownedId });

      await expect(
        Pulls.repository().pullRequestFor({
          connectedBy: adaId,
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
        Pulls.repository().pullRequestFor({
          connectedBy: adaId,
          nodeId: 'PR_1',
        }),
      ).resolves.toBeNull();
    });
  },
);
