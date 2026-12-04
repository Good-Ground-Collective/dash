import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { pullReviewStateSchema } from '#src/github-feed/contracts/pull-reviews/pull-review-state.ts';

afterEach(async () => {
  await ServedGithubFeed.stopAll();
});

class Served {
  static async state(props: {
    harness: GithubFeedHarness;
    userId?: string | null;
    id?: string;
  }) {
    const userId = props.userId === undefined ? adaId : props.userId;
    return (await props.harness.start()).inject({
      url: `/integrations/github/pulls/${props.id ?? 'PR_1'}/review-state`,
      headers: userId === null ? {} : GithubFeedHarness.cookie(userId),
    });
  }

  static async linked(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada-example',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(GithubFeedFixtures.target());
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    return harness;
  }
}

describe('GET /integrations/github/pulls/:id/review-state', () => {
  it('needs a signed-in person', async () => {
    const harness = await Served.linked();

    const response = await Served.state({ harness, userId: null });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it('answers 404 for a pull request none of the person’s connections reach', async () => {
    const harness = await Served.linked();

    const response = await Served.state({ harness, userId: graceId });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'PULL_REQUEST_NOT_FOUND' });
  });

  it('serves what each review action does for a pull request of an owned connection', async () => {
    const harness = await Served.linked();

    const response = await Served.state({ harness });

    expect(response.statusCode).toBe(200);
    expect(pullReviewStateSchema.parse(response.json())).toEqual({
      pullRequestId: 'PR_1',
      connectionKind: 'owned',
      postsAs: 'ada-example',
      headSha: 'sha1',
      actions: {
        approve: { allowed: true, reason: null },
        requestChanges: { allowed: true, reason: null },
        comment: { allowed: true, reason: null },
      },
    });
    expect(harness.permissions.queries).toEqual([{ installationId: '42' }]);
  });
});

describe('GET /integrations/github/pulls/:id/review-state reasons', () => {
  it('serves the reason when the installation may not write pull requests', async () => {
    const harness = await Served.linked();
    harness.permissions.permissions = { pullRequests: 'read' };

    const response = await Served.state({ harness });

    expect(response.json()).toMatchObject({
      actions: {
        approve: {
          allowed: false,
          reason: { code: 'installation-missing-permission' },
        },
      },
    });
  });

  it('reports the owned connection for a pull request both kinds reach', async () => {
    const harness = await Served.linked();
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: guestId,
        kind: 'guest',
        installationId: null,
      }),
    );
    await harness.module.reconcile.syncConnection({ connectionId: guestId });

    const response = await Served.state({ harness });

    expect(response.json()).toMatchObject({ connectionKind: 'owned' });
  });
});
