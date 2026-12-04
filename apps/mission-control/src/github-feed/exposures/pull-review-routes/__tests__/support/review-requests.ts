import {
  adaId,
  GithubFeedFixtures,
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
