import {
  adaId,
  GithubFeedFixtures,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const colleaguesId = '00000000-0000-4000-8000-000000000001';

/** Ada, linked to GitHub as `ada`, and Grace in one workspace, each with their own guest token for acme, both read. */
export class TwoGuestTokens {
  static async harness(): Promise<GithubFeedHarness> {
    const harness = new GithubFeedHarness({ guests: true });
    ServedGithubFeed.track(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    await harness.link({ userId: adaId, login: 'ada' });
    harness.guestFeed.activity = {
      ...GithubFeedFixtures.activity(),
      viewerLogin: 'ada',
      defaultBranchNotice: null,
    };
    for (const [connectionId, connectedBy] of [
      [colleaguesId, graceId],
      [guestId, adaId],
    ] as const) {
      harness.guestTokens.tokens.set(connectionId, {
        organization: 'acme',
        viewerLogin: 'ada',
        token: 'synthetic',
      });
      harness.records.add(
        GithubFeedFixtures.target({
          connectionId,
          kind: 'guest',
          installationId: null,
          connectedBy,
        }),
      );
      await harness.module.reconcile.syncConnection({ connectionId });
    }
    return harness;
  }
}
