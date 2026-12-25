import {
  GithubFeedFixtures,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { headSha } from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Grace in Ada's workspace, linked to GitHub as `grace-reviewer`, whose only way to pull request 1 is the guest token Ada added. */
export class ColleagueOfGuestToken {
  static async harness(): Promise<GithubFeedHarness> {
    const harness = new GithubFeedHarness({ guests: true });
    ServedGithubFeed.track(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    await harness.link({ userId: graceId, login: 'grace-reviewer' });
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
