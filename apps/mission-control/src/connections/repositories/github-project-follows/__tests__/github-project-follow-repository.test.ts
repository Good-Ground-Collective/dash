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
  archiveProject,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { DrizzleGithubProjectFollowRepository } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import { connectionGithubProjectFollowTable } from '#src/connections/repositories/github-project-follows/github-project-follows-table.ts';
import {
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static database() {
    return GithubRecordsDatabase.required(store).database;
  }

  static follows() {
    return new DrizzleGithubProjectFollowRepository({
      database: Stored.database(),
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_github_project_follows',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubProjectFollowRepository',
  () => {
    it('lists what was followed on a connection in the order it was followed, and its ids', async () => {
      const follows = Stored.follows();

      await follows.follow({ connectionId: ownedId, project: launchProject });
      await follows.follow({ connectionId: ownedId, project: archiveProject });

      expect(await follows.list({ connectionId: ownedId })).toEqual([
        launchProject,
        archiveProject,
      ]);
      expect(await follows.idsOf({ connectionId: ownedId })).toEqual([
        'PVT_launch',
        'PVT_archive',
      ]);
    });

    it('has no ids for a connection that follows nothing', async () => {
      expect(await Stored.follows().idsOf({ connectionId: ownedId })).toEqual(
        [],
      );
    });

    it('keeps each connection’s follows apart', async () => {
      const follows = Stored.follows();

      await follows.follow({ connectionId: ownedId, project: launchProject });
      await follows.follow({ connectionId: guestId, project: launchProject });
      await follows.unfollow({
        connectionId: guestId,
        projectId: 'PVT_launch',
      });

      expect(await follows.idsOf({ connectionId: ownedId })).toEqual([
        'PVT_launch',
      ]);
      expect(await follows.idsOf({ connectionId: guestId })).toEqual([]);
    });

    it('follows a Project once and keeps its latest number, title and owner', async () => {
      const follows = Stored.follows();

      await follows.follow({ connectionId: ownedId, project: launchProject });
      await follows.follow({
        connectionId: ownedId,
        project: { ...launchProject, number: 9, title: 'Launch 2027' },
      });

      expect(await follows.list({ connectionId: ownedId })).toEqual([
        { ...launchProject, number: 9, title: 'Launch 2027' },
      ]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleGithubProjectFollowRepository unfollowing',
  () => {
    it('says whether unfollowing removed anything', async () => {
      const follows = Stored.follows();
      await follows.follow({ connectionId: ownedId, project: launchProject });

      expect(
        await follows.unfollow({
          connectionId: ownedId,
          projectId: 'PVT_launch',
        }),
      ).toBe(true);
      expect(
        await follows.unfollow({
          connectionId: ownedId,
          projectId: 'PVT_launch',
        }),
      ).toBe(false);
    });

    it('is deleted with the connection', async () => {
      const follows = Stored.follows();
      await follows.follow({ connectionId: ownedId, project: launchProject });

      await Stored.database()
        .orm.delete(connectionTable)
        .where(eq(connectionTable.id, ownedId));

      expect(
        await Stored.database()
          .orm.select()
          .from(connectionGithubProjectFollowTable)
          .where(eq(connectionGithubProjectFollowTable.connectionId, ownedId)),
      ).toEqual([]);
    });
  },
);
