import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  adaId,
  fixedNow,
  GithubFeedFixtures,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { TwoGuestTokens } from '#src/github-feed/__tests__/support/guest-feed/two-guest-tokens.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { ColleagueOfGuestToken } from '#src/github-feed/exposures/github-feed-routes/__tests__/support/colleague-of-guest-token.ts';
import {
  connectionReads,
  connectionWrites,
  movedRoutes,
  rule,
  connectionPath,
  unreachable,
} from '#src/github-feed/exposures/github-feed-routes/__tests__/support/workspace-route-calls.ts';
import { WorkspaceRouteRequests } from '#src/github-feed/exposures/github-feed-routes/__tests__/support/workspace-route-requests.ts';
import {
  headSha,
  reviewKey,
  ReviewRequests,
} from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
});

afterEach(async () => {
  await ServedGithubFeed.stopAll();
  vi.useRealTimers();
});

describe('GithubFeedRoutes routes without an active workspace', () => {
  it.each(movedRoutes)(
    'answers 401 to $name when nobody is signed in',
    async ({ request }) => {
      const harness = await WorkspaceRouteRequests.harness();

      const response = await WorkspaceRouteRequests.send({ harness, request });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    },
  );

  it.each(movedRoutes)(
    'answers 409 to $name for a session in a workspace the person has left',
    async ({ request }) => {
      const harness = await WorkspaceRouteRequests.harness();
      harness.leave({ userId: adaId, workspaceId: foundingWorkspaceId });

      const response = await WorkspaceRouteRequests.send({
        harness,
        request,
        headers: GithubFeedHarness.cookie(adaId),
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    },
  );
});

describe('GithubFeedRoutes routes for a member of another workspace', () => {
  it.each(unreachable)(
    'answers 404 to $name, as for one that does not exist',
    async ({ request, code }) => {
      const harness = await WorkspaceRouteRequests.harness();

      const response = await WorkspaceRouteRequests.send({
        harness,
        request,
        headers: GithubFeedHarness.cookie(graceId),
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code });
      expect(harness.ownedReviews.submissions).toEqual([]);
      expect(harness.jobs.queries).toEqual([]);
    },
  );

  it('answers 404 for details another workspace already has cached', async () => {
    const harness = await WorkspaceRouteRequests.harness();
    const cached = await ReviewRequests.details(harness);

    const response = await WorkspaceRouteRequests.send({
      harness,
      request: { url: '/integrations/github/pulls/PR_1' },
      headers: GithubFeedHarness.cookie(graceId),
    });

    expect(cached.statusCode).toBe(200);
    expect(response.statusCode).toBe(404);
    expect(harness.pullDetails.queries).toHaveLength(1);
  });
});

describe('GithubFeedRoutes feed for a member who connected nothing', () => {
  class Members {
    /** Ada's read holds a release, and Grace, who connected nothing, is in Ada's workspace. */
    static async harness() {
      const harness = await ServedGithubFeed.synced();
      await ServedGithubFeed.reread(harness, {
        releases: [
          GithubFeedFixtures.release({
            id: 'v1',
            publishedAt: '2026-11-25T10:00:00Z',
          }),
        ],
      });
      harness.join({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        role: 'member',
      });
      return harness;
    }
  }

  it('shows the workspace’s releases, branches and connections with nothing marked as theirs', async () => {
    const feed = await ServedGithubFeed.feedOf(
      await Members.harness(),
      graceId,
      foundingWorkspaceId,
    );

    expect(feed.connections.map(({ id }) => id)).toEqual([ownedId]);
    expect(feed.releases.map(({ tagName }) => tagName)).toEqual(['v1']);
    expect(feed.defaultBranches).toHaveLength(1);
    expect(feed.failedRuns).toHaveLength(1);
    expect([
      feed.reviewRequests,
      feed.myPullRequests,
      feed.recentMerges,
      feed.assignedIssues,
    ]).toEqual([[], [], [], []]);
  });

  it('still shows the person who connected it what is theirs', async () => {
    const feed = await ServedGithubFeed.feedOf(await Members.harness(), adaId);

    expect(feed.reviewRequests.map(({ id }) => id)).toEqual(['PR_1']);
    expect(feed.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(feed.assignedIssues).not.toEqual([]);
  });
});

describe('GithubFeedRoutes feed for two members sharing one connection', () => {
  class Sharing {
    /** Ada's read holds her own open pull request, which asks Grace for a review. */
    static async harness() {
      const harness = await ServedGithubFeed.synced();
      await ServedGithubFeed.reread(harness, {
        authoredPullRequests: [
          GithubFeedFixtures.pullRequest({
            number: 2,
            author: 'ada',
            requestedReviewers: [{ kind: 'user', name: 'Grace' }],
          }),
        ],
      });
      harness.join({
        userId: graceId,
        workspaceId: foundingWorkspaceId,
        role: 'member',
      });
      await harness.link({ userId: graceId, login: 'grace' });
      return harness;
    }
  }

  it('shows each of them their own review requests and pull requests', async () => {
    const harness = await Sharing.harness();

    const ada = await ServedGithubFeed.feedOf(harness, adaId);
    const grace = await ServedGithubFeed.feedOf(
      harness,
      graceId,
      foundingWorkspaceId,
    );

    expect(ada.reviewRequests.map(({ id }) => id)).toEqual(['PR_1']);
    expect(ada.myPullRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(grace.reviewRequests.map(({ id }) => id)).toEqual(['PR_2']);
    expect(grace.myPullRequests.map(({ id }) => id)).toEqual(['PR_1']);
    expect(grace.assignedIssues.map(({ id }) => id)).toEqual(['I_5']);
  });
});

describe('GithubFeedRoutes connection lists for a plain member', () => {
  it.each(connectionReads)('answers $name', async ({ request }) => {
    const harness = await WorkspaceRouteRequests.joined('member');

    const response = await WorkspaceRouteRequests.asMemberGrace(
      harness,
      request,
    );

    expect(response.statusCode).toBe(200);
  });

  it.each(connectionWrites)(
    'refuses $name and stores nothing',
    async ({ request }) => {
      const harness = await WorkspaceRouteRequests.joined('member');
      await harness.ticketLinkRules.add({ connectionId: ownedId, ...rule });
      const before = await harness.ticketLinkRules.listFor({
        connectionId: ownedId,
      });

      const response = await WorkspaceRouteRequests.asMemberGrace(
        harness,
        request,
      );

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        code: 'WORKSPACE_PERMISSION_DENIED',
      });
      expect(
        await harness.ticketLinkRules.listFor({ connectionId: ownedId }),
      ).toEqual(before);
      expect(
        (await harness.reviewBots.listsFor({ connectionIds: [ownedId] })).size,
      ).toBe(0);
    },
  );
});

describe('GithubFeedRoutes connection lists for another owner', () => {
  it('lets an owner who did not make the connection change both lists', async () => {
    const harness = await WorkspaceRouteRequests.joined('owner');

    const bots = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'PUT',
      url: `${connectionPath}/review-bots`,
      payload: { logins: ['acme-review-bot'] },
    });
    const added = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'POST',
      url: `${connectionPath}/ticket-links`,
      payload: rule,
    });
    const removed = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'DELETE',
      url: `${connectionPath}/ticket-links/${String(added.json().rules[0].id)}`,
    });

    expect([bots.statusCode, added.statusCode, removed.statusCode]).toEqual([
      200, 201, 200,
    ]);
  });
});

describe('GithubFeedRoutes reviews by a member who made no connection', () => {
  it('posts through the owned connection as the reader', async () => {
    const harness = await WorkspaceRouteRequests.joined('member');

    const response = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ postedAs: 'grace-reviewer' });
    expect(harness.reviewSubmissions.rows).toMatchObject([
      { userId: graceId, connectionId: ownedId, postedAs: 'grace-reviewer' },
    ]);
  });
});

describe('GithubFeedRoutes reviews with another member’s guest token', () => {
  it('blocks every action in the review state', async () => {
    const harness = await ColleagueOfGuestToken.harness();
    const blocked = {
      allowed: false,
      reason: {
        code: 'guest-token-not-yours',
        message:
          'Only the person who added the token for acme can review with it.',
      },
    };

    const response = await WorkspaceRouteRequests.asMemberGrace(harness, {
      url: '/integrations/github/pulls/PR_1/review-state',
    });

    expect(response.json()).toMatchObject({
      postsAs: null,
      actions: {
        approve: blocked,
        requestChanges: blocked,
        comment: blocked,
      },
    });
  });

  it('refuses the submission before recording it or calling GitHub', async () => {
    const harness = await ColleagueOfGuestToken.harness();

    const response = await WorkspaceRouteRequests.asMemberGrace(harness, {
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      payload: {
        event: 'COMMENT',
        body: 'A note.',
        commitId: headSha,
        idempotencyKey: reviewKey,
      },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({
      code: 'REVIEW_GUEST_TOKEN_NOT_YOURS',
    });
    expect(harness.reviewSubmissions.rows).toEqual([]);
    expect(harness.guestReviews.submissions).toEqual([]);
  });
});

describe('GithubFeedRoutes feed with two people’s tokens for one organization', () => {
  it('lists each item once, marking only the reader’s own connection’s work as theirs', async () => {
    const harness = await TwoGuestTokens.harness();

    const feed = await ServedGithubFeed.feedOf(harness, adaId);

    expect(feed.connections).toHaveLength(2);
    expect(feed.failedRuns).toHaveLength(1);
    expect(feed.defaultBranches).toHaveLength(1);
    expect(feed.reviewRequests).toHaveLength(1);
    expect(feed.reviewRequests[0]?.connectionId).toBe(guestId);
  });
});
