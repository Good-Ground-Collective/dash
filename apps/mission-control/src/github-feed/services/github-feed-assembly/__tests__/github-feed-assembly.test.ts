import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { GithubFeed } from '#src/github-feed/contracts/github-feed.ts';
import { AssembledConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';
import { CheckedConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/checked-connections.ts';
import { SharedConnection } from '#src/github-feed/services/github-feed-assembly/__tests__/support/shared-connection.ts';
import {
  colleaguesId,
  TwoPeopleConnections,
} from '#src/github-feed/services/github-feed-assembly/__tests__/support/two-people-connections.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const asAda = { readerUserId: adaId, readerLogin: 'ada' };

describe('GithubFeedAssembly', () => {
  it('matches the reader’s login without regard to case', () => {
    const feed = GithubFeedAssembly.assemble([AssembledConnections.read()], {
      readerUserId: adaId,
      readerLogin: 'ADA',
    });

    expect(feed.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(feed.reviewRequests.map(({ id }) => id)).toEqual(['PR_1']);
    expect(feed.assignedIssues[0]?.assignees).toEqual(['ada', 'grace']);
  });

  it('takes nothing from the login a connection was read for', () => {
    const feed = GithubFeedAssembly.assemble(
      [AssembledConnections.read({ viewerLogin: null })],
      asAda,
    );

    expect(feed.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(feed.reviewRequests.map(({ id }) => id)).toEqual(['PR_1']);
  });
});

describe('GithubFeedAssembly one item seen by several connections', () => {
  it('lists an item two connections both see once, newest first, naming both', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        AssembledConnections.read(),
        AssembledConnections.read({ connectionId: guestId, kind: 'guest' }),
      ],
      asAda,
    );

    expect(feed.connections.map(({ kind }) => kind)).toEqual([
      'owned',
      'guest',
    ]);
    expect(feed.myPullRequests).toHaveLength(1);
    expect(feed.myPullRequests[0]?.connectionIds).toEqual(
      [ownedId, guestId].toSorted(),
    );
    expect(feed.myPullRequests[0]?.connectionId).toBe(
      feed.myPullRequests[0]?.connectionIds[0],
    );
  });

  it('names every connection that saw an item, in every group', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        AssembledConnections.read(),
        AssembledConnections.read({ connectionId: guestId, kind: 'guest' }),
      ],
      asAda,
    );
    const both = [ownedId, guestId].toSorted();

    expect(feed.reviewRequests[0]?.connectionIds).toEqual(both);
    expect(feed.assignedIssues[0]?.connectionIds).toEqual(both);
    expect(feed.failedRuns[0]?.connectionIds).toEqual(both);
  });
});

describe('GithubFeedAssembly check rollups', () => {
  it('leaves out a check rollup stored for an older head', () => {
    const read = AssembledConnections.read();
    const [rollup] = read.records.checkRollups;
    const stale = AssembledConnections.read({
      records: {
        ...read.records,
        checkRollups:
          rollup === undefined ? [] : [{ ...rollup, headSha: 'old' }],
      },
    });

    const feed = GithubFeedAssembly.assemble([stale], asAda);

    expect(feed.reviewRequests[0]?.checks).toBeNull();
  });
});

describe('GithubFeedAssembly pull request checks', () => {
  it('names the failing checks on each of the viewer’s pull requests, and counts every check', () => {
    const connection = CheckedConnections.read();
    const counted = {
      ...connection,
      records: {
        ...connection.records,
        checkRollups: [
          {
            pullRequestNodeId: 'PR_2',
            headSha: 'sha2',
            state: 'failure' as const,
            successCount: 3,
            failureCount: 1,
            pendingCount: 1,
          },
        ],
      },
    };

    const feed = GithubFeedAssembly.assemble([counted], asAda);

    expect(feed.myPullRequests).toEqual([
      expect.objectContaining({
        id: 'PR_2',
        failingChecks: [
          {
            name: 'lint',
            description: 'Lint failed',
            kind: 'check_run',
            app: 'github-actions',
            url: 'https://github.com/acme/app/runs/2',
            jobId: 12,
          },
        ],
        checkCount: 5,
      }),
    ]);
    expect(feed.reviewRequests[0]).not.toHaveProperty('failingChecks');
  });

  it('counts none for a pull request whose checks were never read', () => {
    const feed = GithubFeedAssembly.assemble(
      [CheckedConnections.read()],
      asAda,
    );

    expect(feed.myPullRequests[0]).toMatchObject({ checkCount: 0 });
  });
});

describe('GithubFeedAssembly for a reader who did not make the connection', () => {
  it('shows what the connection read with none of it as theirs', () => {
    const feed = GithubFeedAssembly.assemble([AssembledConnections.read()], {
      readerUserId: graceId,
      readerLogin: 'hopper',
    });

    expect([
      feed.reviewRequests,
      feed.myPullRequests,
      feed.recentMerges,
      feed.assignedIssues,
    ]).toEqual([[], [], [], []]);
    expect(feed.connections).toHaveLength(1);
    expect(feed.failedRuns).not.toEqual([]);
    expect(feed.defaultBranches).not.toEqual([]);
  });
});

describe('GithubFeedAssembly two people’s connections to one organization', () => {
  it.each([
    [
      'their own first',
      [TwoPeopleConnections.readers(), TwoPeopleConnections.colleagues()],
    ],
    [
      'their own last',
      [TwoPeopleConnections.colleagues(), TwoPeopleConnections.readers()],
    ],
  ])(
    'lists each item once, as the reader’s own connection saw it, with %s',
    (_order, connections) => {
      const feed = GithubFeedAssembly.assemble(connections, asAda);

      const shared = [feed.releases, feed.failedRuns, feed.defaultBranches];
      expect(shared.map((items) => items.length)).toEqual([1, 1, 1]);
      expect(feed.releases[0]).toMatchObject({
        tagName: 'v1',
        connectionId: guestId,
        connectionIds: [colleaguesId, guestId],
      });
      expect(feed.failedRuns[0]?.workflowName).toBe('ci');
      expect(feed.defaultBranches[0]?.headSha).toBe('main-head');
      expect(feed.reviewRequests.map(({ title }) => title)).toEqual([
        'Change 1',
      ]);
      expect(feed.myPullRequests.map(({ title }) => title)).toEqual([
        'Change 2',
      ]);
      expect(feed.assignedIssues).toHaveLength(1);
      expect(feed.assignedIssues[0]?.title).not.toContain('theirs');
      expect(feed.reviewRequests[0]?.connectionId).toBe(guestId);
    },
  );

  it('lists each item once for a member with no connection, none of them theirs', () => {
    const feed = GithubFeedAssembly.assemble(
      [TwoPeopleConnections.readers(), TwoPeopleConnections.colleagues()],
      {
        readerUserId: '00000000-0000-4000-8000-0000000000ff',
        readerLogin: 'hopper',
      },
    );

    expect(
      [feed.releases, feed.failedRuns, feed.defaultBranches].map(
        (items) => items.length,
      ),
    ).toEqual([1, 1, 1]);
    expect(feed.releases[0]?.connectionId).toBe(colleaguesId);
    expect([
      feed.reviewRequests,
      feed.myPullRequests,
      feed.recentMerges,
      feed.assignedIssues,
    ]).toEqual([[], [], [], []]);
  });
});

const asMember = { readerUserId: graceId, readerLogin: 'bob' };
const nothing = {
  reviewRequests: [],
  myPullRequests: [],
  recentMerges: [],
  assignedIssues: [],
};

class Personal {
  static of(feed: GithubFeed) {
    const ids = (items: readonly { id: string }[]) =>
      items.map(({ id }) => id).toSorted();
    return {
      reviewRequests: ids(feed.reviewRequests),
      myPullRequests: ids(feed.myPullRequests),
      recentMerges: ids(feed.recentMerges),
      assignedIssues: ids(feed.assignedIssues),
    };
  }
}

describe('GithubFeedAssembly readers of one shared connection', () => {
  it('gives its owner only their own work, a team request among it', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], asAda);

    expect(Personal.of(feed)).toEqual({
      reviewRequests: ['PR_1'],
      myPullRequests: ['PR_2'],
      recentMerges: ['PR_3'],
      assignedIssues: ['I_5'],
    });
  });

  it('gives another member only their own, matching the login in any case', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      ...asMember,
      readerLogin: 'BOB',
    });

    expect(Personal.of(feed)).toEqual({
      reviewRequests: ['PR_2'],
      myPullRequests: ['PR_7'],
      recentMerges: ['PR_4'],
      assignedIssues: ['I_6'],
    });
  });

  it('gives a reader with no linked login nothing, work with no author included', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      readerUserId: adaId,
      readerLogin: null,
    });

    expect(Personal.of(feed)).toEqual(nothing);
  });

  it('does not read a team reviewer as the person of the same name', () => {
    const feed = GithubFeedAssembly.assemble([SharedConnection.read()], {
      ...asMember,
      readerLogin: 'platform',
    });

    expect(Personal.of(feed)).toEqual(nothing);
  });

  it('goes by the linked login on the reader’s own guest connection too', () => {
    const feed = GithubFeedAssembly.assemble(
      [SharedConnection.bobsGuest()],
      asMember,
    );

    expect(Personal.of(feed).myPullRequests).toEqual(['PR_7']);
    expect(Personal.of(feed).reviewRequests).toEqual(['PR_2']);
  });
});
