import {
  adaId,
  GithubFeedFixtures,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { headSha } from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';

/** Ada, whose only way to pull request 1 is a guest connection. */
export class GuestReviewers {
  static async reviewer(): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada-example',
    });
    ServedGithubFeed.track(harness);
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada-example',
      token: 'synthetic',
    });
    harness.guestFeed.activity = {
      ...GithubFeedFixtures.activity(),
      viewerLogin: 'ada-example',
      defaultBranchNotice: null,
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
