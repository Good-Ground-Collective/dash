import { vi } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  guestId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubFeedHarness } from '#src/github-feed/__tests__/support/github-feed-harness.ts';
import { guestFixtureToken } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import { ServedGithubFeed } from '#src/github-feed/__tests__/support/served-github-feed.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Ada's guest connection to the acme organization, read as the guest reader reports the default branch of `acme/app`: a passing `codecov/patch` and a failing `build` are the checks in view. */
export class GuestServedFeed {
  /** Ada with a guest connection and a rule watching `pattern` in every repository, not yet read. */
  static async linked(pattern: string): Promise<GithubFeedHarness> {
    const harness = await new GithubFeedHarness({ guests: true }).link({
      userId: adaId,
      login: 'ada',
    });
    ServedGithubFeed.track(harness);
    harness.records.add(
      GithubFeedFixtures.target({
        connectionId: guestId,
        kind: 'guest',
        installationId: null,
        connectedBy: adaId,
      }),
    );
    harness.guestTokens.tokens.set(guestId, {
      organization: 'acme',
      viewerLogin: 'ada',
      token: guestFixtureToken,
    });
    await harness.watchedChecks.addRule({
      userId: adaId,
      repository: '*',
      pattern,
    });
    return harness;
  }

  /** Reads the guest connection fifteen minutes after the last read, the default branch standing as `head` says. */
  static async read(props: {
    harness: GithubFeedHarness;
    head?: { state: 'success' | 'failure' | null; checksTruncated: boolean };
    truncated?: boolean;
  }): Promise<void> {
    const { defaultBranches, checks } = GithubFeedFixtures.checkReads();
    props.harness.guestFeed.activity = {
      ...GithubFeedFixtures.activity(),
      defaultBranches: defaultBranches.map((branch) => ({
        ...branch,
        ...props.head,
      })),
      checks,
      viewerLogin: 'ada',
      defaultBranchNotice: null,
      truncated: props.truncated ?? false,
    };
    vi.setSystemTime(new Date(Date.now() + 15 * 60_000));
    await props.harness.module.reconcile.syncConnection({
      connectionId: guestId,
    });
  }

  static async watchedState(harness: GithubFeedHarness) {
    const feed = await ServedGithubFeed.feedOf(harness, adaId);
    return feed.defaultBranches[0]?.watchedState;
  }

  static async openBreaks(harness: GithubFeedHarness) {
    const open = await harness.needsYou.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: adaId,
    });
    return open.filter(({ kind }) => kind === 'major_break');
  }
}
