import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import {
  adaId,
  fixedNow,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { PullRequestRateLimitedError } from '#src/github-feed/errors.ts';
import { PullReviewSubmitRoutes } from '#src/github-feed/exposures/pull-review-routes/pull-review-submit-routes.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { GuestReviewers } from '#src/github-feed/exposures/pull-review-routes/__tests__/support/guest-reviewers.ts';
import { ReconcileRequests } from '#src/github-feed/exposures/pull-review-routes/__tests__/support/reconcile-requests.ts';
import {
  headSha,
  reviewKey,
  ReviewRequests,
} from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

afterEach(async () => {
  vi.restoreAllMocks();
  await ServedGithubFeed.stopAll();
});

describe('POST /integrations/github/pulls/:id/reviews through a guest connection', () => {
  it('posts the review with the guest token and records it', async () => {
    const harness = await GuestReviewers.reviewer();

    const response = await ReviewRequests.post({ harness });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      state: 'APPROVED',
      postedAs: 'ada-example',
    });
    expect(harness.guestReviews.submissions).toMatchObject([
      { repository: 'acme/app', number: 1, commitSha: headSha },
    ]);
    expect(harness.ownedReviews.submissions).toEqual([]);
    expect(harness.reviewSubmissions.rows).toMatchObject([
      { connectionId: guestId, connectionKind: 'guest' },
    ]);
  });
});

describe('POST /integrations/github/pulls/:id/reviews asking for a read', () => {
  it('requests a read of the owned connection after an owned review', async () => {
    const harness = await ReviewRequests.reviewer();
    const reads = new ReconcileRequests();

    await ReviewRequests.post({ harness });

    expect(reads.owned).toEqual([ownedId]);
    expect(reads.guest).toEqual([]);
  });

  it('requests a read of the guest connection after a guest review', async () => {
    const harness = await GuestReviewers.reviewer();
    const reads = new ReconcileRequests();

    await ReviewRequests.post({ harness });

    expect(reads.guest).toEqual([guestId]);
    expect(reads.owned).toEqual([]);
  });
});

class AdaWorkspace {
  static held(): InMemoryWorkspaces {
    return new InMemoryWorkspaces({
      members: [
        {
          workspaceId: foundingWorkspaceId,
          userId: adaId,
          role: 'owner',
          lastUsedAt: null,
          createdAt: fixedNow,
        },
      ],
    });
  }
}

describe('POST /integrations/github/pulls/:id/reviews 429 without a reset time', () => {
  it('sets retry-after to a minute', async () => {
    const app = await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        {
          plugin: async (instance) => {
            new PullReviewSubmitRoutes({
              submissions: {
                submit: async () => {
                  await Promise.resolve();
                  throw new PullRequestRateLimitedError({
                    cause: new Error('limited'),
                    resetAt: null,
                  });
                },
              },
              identity: {
                session: async (): Promise<PrincipalSession> => {
                  await Promise.resolve();
                  return {
                    principalId: adaId,
                    kind: 'user',
                    expiresAt: fixedNow,
                    workspaceId: foundingWorkspaceId,
                  };
                },
              },
              workspaces: AdaWorkspace.held(),
            }).register(instance);
          },
        },
      ],
    }).build();

    const response = await app.inject({
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
      },
    });
    await app.close();

    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBe('60');
  });
});
