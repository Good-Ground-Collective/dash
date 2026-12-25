import type { InjectOptions } from 'fastify';

import {
  GithubFeedFixtures,
  graceId,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import {
  headSha,
  ReviewRequests,
} from '#src/github-feed/exposures/pull-review-routes/__tests__/support/review-requests.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

/** Requests to the GitHub routes from people in and out of the workspace holding the connection. */
export class WorkspaceRouteRequests {
  /** Ada's workspace holds the acme connection she made, read once. Grace's workspace holds nothing. */
  static async harness(): Promise<GithubFeedHarness> {
    return ReviewRequests.reviewer();
  }

  /** As `harness`, with Grace in Ada's workspace too, linked to GitHub as `grace`. */
  static async joined(role: WorkspaceRole): Promise<GithubFeedHarness> {
    const harness = await WorkspaceRouteRequests.harness();
    harness.join({ userId: graceId, workspaceId: foundingWorkspaceId, role });
    await harness.link({ userId: graceId, login: 'grace-reviewer' });
    return harness;
  }

  static async send(props: {
    harness: GithubFeedHarness;
    request: InjectOptions;
    headers?: Record<string, string>;
  }) {
    return (await props.harness.start()).inject({
      ...props.request,
      headers: props.headers ?? {},
    });
  }

  static asMemberGrace(harness: GithubFeedHarness, request: InjectOptions) {
    return WorkspaceRouteRequests.send({
      harness,
      request,
      headers: GithubFeedHarness.cookie(graceId, foundingWorkspaceId),
    });
  }
}

/** Grace in Ada's workspace, whose only way to pull request 1 is the guest token Ada added. */
export class ColleagueOfGuestToken {
  static async harness(): Promise<GithubFeedHarness> {
    const harness = new GithubFeedHarness({ guests: true });
    ServedGithubFeed.track(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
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
