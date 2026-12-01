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

  it('shows a pull request with no checks permission as having none', async () => {
    const acme = new AcmeWidgetsGithub();
    const refused = {
      status: 403,
      body: { message: 'Resource not accessible' },
    };
    for (const path of [
      `${apiRepo}/commits/${headSha}/check-runs`,
      `${apiRepo}/commits/${headSha}/status`,
      `${apiRepo}/actions/runs`,
    ]) {
      acme.github.on({ method: 'GET', path, reply: refused });
    }

    const activity = await acme.read();

    expect(activity.authoredPullRequests[0]?.checks).toBeNull();
    expect(activity.failedRuns).toEqual([]);
  });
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
