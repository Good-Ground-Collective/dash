import type { GuestActivityFeed } from '@dash/integrations-core';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type {
  GithubSnapshot,
  GithubSource,
  GithubSyncTarget,
} from '#src/github-feed/contracts/github-source.ts';
import {
  ConnectorUnknownError,
  GuestTokenUnreadableError,
} from '#src/github-feed/errors.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

/**
 * Reads `guest` connections with the fine-grained token their owner gave, opened from the
 * vault for the read only. The token acts as the person, so the login it reports decides
 * whose reviews, pull requests and issues count. Only what the person is involved in comes
 * back: no releases, and no default branches the person has no stake in.
 */
export class GuestGithubSource implements GithubSource {
  readonly kind = 'guest';
  private readonly feed: GuestActivityFeed;
  private readonly tokens: Pick<GithubGuestVault, 'open'>;
  private readonly reviewBotLogin: string;

  constructor(props: {
    feed: GuestActivityFeed;
    tokens: Pick<GithubGuestVault, 'open'>;
    reviewBotLogin: string;
  }) {
    this.feed = props.feed;
    this.tokens = props.tokens;
    this.reviewBotLogin = props.reviewBotLogin;
  }

  async read(target: GithubSyncTarget): Promise<GithubSnapshot> {
    if (target.connectedBy === null) {
      throw new ConnectorUnknownError({ connectionId: target.connectionId });
    }
    const opened = await this.tokens.open({
      connectionId: target.connectionId,
    });
    if (opened === null) {
      throw new GuestTokenUnreadableError({
        connectionId: target.connectionId,
      });
    }

    const { viewerLogin, ...activity } = await this.feed.read({
      connectionId: target.connectionId,
      organization: opened.organization,
      token: opened.token,
    });
    return {
      viewerLogin,
      records: ActivityRecords.from({
        activity,
        viewerLogin,
        reviewBotLogin: this.reviewBotLogin,
      }),
      releaseReads: ActivityRecords.releaseReads(activity),
      passedWorkflows: [],
      truncated: activity.truncated,
    };
  }
}
