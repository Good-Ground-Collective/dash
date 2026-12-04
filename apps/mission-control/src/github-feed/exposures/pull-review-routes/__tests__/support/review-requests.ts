import { vi } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';

export const headSha = 'a'.repeat(40);
export const reviewKey = '30000000-0000-4000-8000-000000000001';

type ReviewField = 'event' | 'body' | 'commitId' | 'idempotencyKey';

export class ReviewRequests {
  static async post(props: {
    harness: GithubFeedHarness;
    userId?: string | null;
    body?: Partial<Record<ReviewField, string | undefined>>;
  }) {
    const userId = props.userId === undefined ? adaId : props.userId;
    return (await props.harness.start()).inject({
      method: 'POST',
      url: '/integrations/github/pulls/PR_1/reviews',
      headers: userId === null ? {} : GithubFeedHarness.cookie(userId),
      payload: {
        event: 'APPROVE',
        commitId: headSha,
        idempotencyKey: reviewKey,
        ...props.body,
      },
    });
  }

  static async details(harness: GithubFeedHarness) {
    return (await harness.start()).inject({
      url: '/integrations/github/pulls/PR_1',
      headers: GithubFeedHarness.cookie(adaId),
    });
  }

  /** Ada, who reviews pull request 1 on a head commit a review can name. */
  static async reviewer(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada-example',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(GithubFeedFixtures.target());
    harness.feed.activity = {
      ...GithubFeedFixtures.activity(),
      reviewRequests: [GithubFeedFixtures.pullRequest({ number: 1, headSha })],
    };
    await harness.module.reconcile.syncConnection({ connectionId: ownedId });
    return harness;
  }
}

/** Ada, whose only way to pull request 1 is a guest connection. */
export class GuestReviewers {
  static async reviewer(): Promise<GithubFeedHarness> {
    const harness = new GithubFeedHarness({ guests: true });
    ServedGithubFeed.track(harness);
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
    harness.guestFeed.activity = {
      ...GithubFeedFixtures.activity(),
      viewerLogin: 'ada-example',
      reviewRequests: [GithubFeedFixtures.pullRequest({ number: 1, headSha })],
    };
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: guestId,
        kind: 'guest',
        installationId: null,
      }),
    );
    await harness.module.reconcile.syncConnection({ connectionId: guestId });
    return harness;
  }
}

/** Records which connection each review asked the reads to refresh, without starting a read. */
export class ReconcileRequests {
  readonly owned: string[] = [];
  readonly guest: string[] = [];

  constructor(harness: GithubFeedHarness) {
    const workflows = harness.module['workflows'];
    vi.spyOn(workflows, 'syncConnection').mockImplementation(
      async ({ connectionId }) => {
        await Promise.resolve();
        this.owned.push(connectionId);
      },
    );
    vi.spyOn(workflows, 'syncGuestConnection').mockImplementation(
      async ({ connectionId }) => {
        await Promise.resolve();
        this.guest.push(connectionId);
      },
    );
  }
}
