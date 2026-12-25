import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { AssembledConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';
import {
  CheckedConnections,
  failingSince,
} from '#src/github-feed/services/github-feed-assembly/__tests__/support/checked-connections.ts';
import {
  colleaguesId,
  TwoPeopleConnections,
} from '#src/github-feed/services/github-feed-assembly/__tests__/support/two-people-connections.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const asAda = { readerUserId: adaId };

describe('GithubFeedAssembly', () => {
  it('matches the viewer’s login without regard to case', () => {
    const feed = GithubFeedAssembly.assemble(
      [AssembledConnections.read({ viewerLogin: 'ADA' })],
      asAda,
    );

    expect(feed.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(feed.reviewRequests.map(({ id }) => id)).toEqual(['PR_1']);
    expect(feed.assignedIssues[0]?.assignees).toEqual(['ada', 'grace']);
  });

  it('shows no personal groups for a connection never read for anyone', () => {
    const feed = GithubFeedAssembly.assemble(
      [AssembledConnections.read({ viewerLogin: null })],
      asAda,
    );

    expect(feed.reviewRequests).toEqual([]);
    expect(feed.myPullRequests).toEqual([]);
    expect(feed.assignedIssues).toEqual([]);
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

describe('GithubFeedAssembly default branches', () => {
  it('shows each default branch with its head and state, failing checks first, with when they began failing', () => {
    const feed = GithubFeedAssembly.assemble(
      [CheckedConnections.read()],
      asAda,
    );

    expect(feed.defaultBranches).toEqual([
      {
        repository: {
          fullName: 'acme/app',
          url: 'https://github.com/acme/app',
        },
        connectionIds: [ownedId],
        branch: 'main',
        headSha: 'main-head',
        state: 'failure',
        watchedState: 'none',
        checksTruncated: false,
        checks: [
          expect.objectContaining({
            name: 'build',
            state: 'failure',
            failingSince,
            watched: false,
            watchSource: null,
          }),
          expect.objectContaining({
            name: 'codecov/patch',
            state: 'success',
            failingSince: null,
          }),
        ],
      },
    ]);
  });

  it('names every connection that read a repository, sorted, whichever synced last', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        CheckedConnections.read({
          connectionId: guestId,
          kind: 'guest',
          lastSyncedAt: '2026-11-26T12:00:00.000Z',
        }),
        CheckedConnections.read({
          lastSyncedAt: '2026-11-26T11:00:00.000Z',
        }),
      ],
      asAda,
    );

    expect(feed.defaultBranches[0]?.connectionIds).toEqual(
      [ownedId, guestId].toSorted(),
    );
  });
});

describe('GithubFeedAssembly default branch heads', () => {
  it('leaves the state null for a head whose checks could not be read, and drops checks of an older head', () => {
    const connection = CheckedConnections.read();
    const stale = {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchState: null,
          defaultBranchHeadSha: 'newer-head',
        })),
      },
    };

    const feed = GithubFeedAssembly.assemble([stale], asAda);

    expect(feed.defaultBranches).toEqual([
      expect.objectContaining({
        headSha: 'newer-head',
        state: null,
        checks: [],
      }),
    ]);
  });

  it('shows no default branch for a repository whose head was never read', () => {
    const connection = CheckedConnections.read();
    const unread = {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchHeadSha: null,
        })),
      },
    };

    expect(
      GithubFeedAssembly.assemble([unread], asAda).defaultBranches,
    ).toEqual([]);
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
      { readerUserId: '00000000-0000-4000-8000-0000000000ff' },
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
