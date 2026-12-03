import { activitySchema } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsGithub,
  apiRepo,
} from '#src/services/github-guest/__tests__/support/acme-widgets-github.ts';
import {
  GuestGithubPayloads,
  headSha,
  storefront,
} from '#src/services/github-guest/__tests__/support/guest-github-payloads.ts';

describe('GithubGuestActivityFeed what the person is involved in', () => {
  it('shows the review requests, pull requests and assigned issues of the organization, as the person', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.viewerLogin).toBe('ada-example');
    expect(activity.reviewRequests.map(({ externalId }) => externalId)).toEqual(
      ['PR_review'],
    );
    expect(
      activity.authoredPullRequests.map(({ externalId }) => externalId),
    ).toEqual(['PR_mine']);
    expect(activity.assignedIssues).toMatchObject([
      {
        externalId: 'I_assigned',
        repositoryId: 'R_storefront',
        assignees: ['ada-example'],
      },
    ]);
    expect(activity.repositories).toMatchObject([
      { externalId: 'R_storefront', fullName: storefront },
    ]);
    expect(activity.truncated).toBe(false);
  });

  it('answers the same shape an installation does', async () => {
    const { viewerLogin: _viewer, ...activity } =
      await new AcmeWidgetsGithub().read();

    expect(() => activitySchema.parse(activity)).not.toThrow();
  });

  it('lists the requested reviewers, people and teams', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.reviewRequests[0]?.requestedReviewers).toEqual([
      { kind: 'user', name: 'ada-example' },
      { kind: 'team', name: 'storefront-reviewers' },
    ]);
  });

  it('reads no releases, default branches or merges, which are not about the person', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity).toMatchObject({
      releases: [],
      releaseReads: [],
      defaultBranches: [],
      mergedPullRequests: [],
    });
  });
});

describe('GithubGuestActivityFeed size and reviews', () => {
  it('reports the size of each pull request', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.reviewRequests[0]?.size).toEqual({
      additions: 120,
      deletions: 30,
      changedFiles: 6,
    });
  });

  it('reports each reviewer’s latest submitted review, case-insensitively by login, and drops pending ones', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.reviewRequests[0]?.latestReviews).toEqual([
      {
        login: 'Octo-Bot',
        bot: true,
        state: 'APPROVED',
        commitSha: headSha,
        submittedAt: '2026-12-01T11:00:00Z',
      },
      {
        login: 'ghost',
        bot: false,
        state: 'CHANGES_REQUESTED',
        commitSha: headSha,
        submittedAt: '2026-12-01T10:30:00Z',
      },
    ]);
    expect(activity.authoredPullRequests[0]?.latestReviews).toEqual([]);
  });
});

describe('GithubGuestActivityFeed review reads', () => {
  it('reads the reviews of every pull request, for its own number', async () => {
    const acme = new AcmeWidgetsGithub();

    await acme.read();

    expect(
      acme.github.calls
        .filter(({ path }) => path.endsWith('/reviews'))
        .map(({ path }) => path),
    ).toEqual([`${apiRepo}/pulls/7/reviews`, `${apiRepo}/pulls/12/reviews`]);
  });

  it.each([403, 404])(
    'shows no reviews, and still reads the pull request, when GitHub answers %i',
    async (status) => {
      const acme = new AcmeWidgetsGithub();
      acme.github.on({
        method: 'GET',
        path: `${apiRepo}/pulls/7/reviews`,
        reply: { status, body: { message: 'refused' } },
      });

      const activity = await acme.read();

      expect(activity.reviewRequests[0]).toMatchObject({
        externalId: 'PR_review',
        latestReviews: [],
      });
    },
  );

  it('reads the last page too when there are more than a hundred reviews, so the newest count', async () => {
    const acme = new AcmeWidgetsGithub();
    const path = `${apiRepo}/pulls/7/reviews`;
    const review = (state: string, submittedAt: string) => ({
      user: GuestGithubPayloads.person('octo-bot'),
      state,
      commit_id: headSha,
      submitted_at: submittedAt,
    });
    acme.github.on({
      method: 'GET',
      path,
      reply: (call) =>
        call.query.get('page') === '3'
          ? { body: [review('APPROVED', '2026-12-01T12:00:00Z')] }
          : {
              body: [review('COMMENTED', '2026-12-01T09:00:00Z')],
              headers: {
                link: `<https://api.github.com${path}?per_page=100&page=2>; rel="next", <https://api.github.com${path}?per_page=100&page=3>; rel="last"`,
              },
            },
    });

    const activity = await acme.read();

    expect(activity.reviewRequests[0]?.latestReviews).toMatchObject([
      { login: 'octo-bot', state: 'APPROVED' },
    ]);
    expect(
      acme.github
        .callsTo({ method: 'GET', path })
        .map(({ query }) => query.get('page')),
    ).toEqual([null, '3']);
  });
});

describe('GithubGuestActivityFeed searches', () => {
  it('uses the three user-scoped queries of the organization', async () => {
    const acme = new AcmeWidgetsGithub();

    await acme.read();

    expect(
      acme.github
        .callsTo({ method: 'GET', path: '/search/issues' })
        .map(({ query }) => query.get('q')),
    ).toEqual([
      'is:pr is:open review-requested:@me archived:false org:acme-widgets',
      'is:pr is:open author:@me archived:false org:acme-widgets',
      'is:issue is:open assignee:@me archived:false org:acme-widgets',
    ]);
  });

  it('says the read is partial when a search has more than it read', async () => {
    const acme = new AcmeWidgetsGithub();
    acme.github.on({
      method: 'GET',
      path: '/search/issues',
      reply: { body: { total_count: 90, items: [] } },
    });

    expect((await acme.read()).truncated).toBe(true);
  });
});

describe('GithubGuestActivityFeed checks', () => {
  it('reads the checks of each pull request’s head, the failing ones for the person’s own', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.authoredPullRequests[0]?.checks).toEqual({
      state: 'failure',
      success: 2,
      failure: 1,
      pending: 1,
    });
    expect(activity.authoredPullRequests[0]?.checksUnreadable).toBe(false);
    expect(activity.checks).toEqual([
      expect.objectContaining({
        subjectKind: 'pull_request',
        subjectId: 'PR_mine',
        headSha,
        name: 'build',
        state: 'failure',
        jobId: null,
      }),
    ]);
  });

  it('shows the latest failed run of each workflow on the person’s pull request', async () => {
    const activity = await new AcmeWidgetsGithub().read();

    expect(activity.failedRuns).toMatchObject([
      {
        externalId: 'WFR_ci_41',
        pullRequestId: 'PR_mine',
        workflowName: 'ci',
        conclusion: 'failure',
      },
    ]);
  });
});

describe('GithubGuestActivityFeed checks GitHub does not show', () => {
  const replies = {
    empty: { body: { total_count: 0, check_runs: [], statuses: [] } },
    refused: {
      status: 403,
      body: { message: 'Resource not accessible by personal access token' },
    },
    absent: { status: 404, body: { message: 'Not Found' } },
  };

  it.each([
    ['both are readable and empty', 'empty', 'empty', false],
    ['GitHub no longer has the commit', 'absent', 'absent', false],
    ['everything is refused', 'refused', 'refused', true],
    [
      'the check runs are refused beside readable statuses',
      'refused',
      'empty',
      true,
    ],
    [
      'the check runs are absent beside readable statuses',
      'absent',
      'empty',
      true,
    ],
    [
      'the check runs are absent beside refused statuses',
      'absent',
      'refused',
      true,
    ],
  ] as const)(
    'when %s, shows the checks as unreadable: %s',
    async (_case, runs, statuses, unreadable) => {
      const acme = new AcmeWidgetsGithub();
      const head = `${apiRepo}/commits/${headSha}`;
      acme.github
        .on({ method: 'GET', path: `${head}/check-runs`, reply: replies[runs] })
        .on({ method: 'GET', path: `${head}/status`, reply: replies[statuses] })
        .on({
          method: 'GET',
          path: `${apiRepo}/actions/runs`,
          reply: replies.refused,
        });

      const activity = await acme.read();

      for (const pullRequest of [
        ...activity.authoredPullRequests,
        ...activity.reviewRequests,
      ]) {
        expect(pullRequest).toMatchObject({
          checks: null,
          checksUnreadable: unreadable,
        });
      }
      expect(activity.failedRuns).toEqual([]);
    },
  );
});

describe('GithubGuestActivityFeed conditional requests', () => {
  it('asks again with every ETag it was given, so an unchanged read costs no rate limit', async () => {
    const acme = new AcmeWidgetsGithub();
    acme.github.on({
      method: 'GET',
      path: `${apiRepo}/pulls/12`,
      reply: {
        body: GuestGithubPayloads.pull({
          nodeId: 'PR_mine',
          number: 12,
          author: 'ada-example',
        }),
        headers: { etag: '"pull-12"' },
      },
    });

    const first = await acme.read();
    const callsBefore = acme.github.calls.length;
    const second = await acme.read();

    const conditional = acme.github.calls
      .slice(callsBefore)
      .filter(({ path }) =>
        ['/user', '/search/issues', `${apiRepo}/pulls/12`].includes(path),
      );
    expect(conditional).toHaveLength(5);
    expect(conditional.every(({ ifNoneMatch }) => ifNoneMatch !== null)).toBe(
      true,
    );
    expect(second).toEqual(first);
  });
});
