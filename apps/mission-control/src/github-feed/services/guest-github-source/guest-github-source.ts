import type {
  GuestActivityFeed,
  GuestActivityQuery,
} from '@dash/integrations-core';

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
import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { recentActivityRetentionMs } from '#src/github-feed/definitions/feed-retention/feed-retention.ts';
import { GuestDefaultBranchScope } from '#src/github-feed/services/guest-github-source/guest-default-branch-scope.ts';

/**
 * Reads `guest` connections with the classic token their owner gave, opened from the
 * vault for the read only. The token acts as the person, so the login it reports decides
 * whose reviews, pull requests and issues count. What the person is involved in comes back,
 * and the default branches of the repositories their watch rules and watched repositories
 * cover, with their pull requests merged and the releases published within the recent
 * activity window, as an installation's read gives; no default branches the person does
 * not watch.
 */
export class GuestGithubSource implements GithubSource {
  readonly kind = 'guest';
  private readonly feed: GuestActivityFeed;
  private readonly tokens: Pick<GithubGuestVault, 'open'>;
  private readonly watchedChecks: Pick<
    WatchedChecksRepository,
    'rulesFor' | 'overridesFor'
  >;

  constructor(props: {
    feed: GuestActivityFeed;
    tokens: Pick<GithubGuestVault, 'open'>;
    watchedChecks: Pick<WatchedChecksRepository, 'rulesFor' | 'overridesFor'>;
  }) {
    this.feed = props.feed;
    this.tokens = props.tokens;
    this.watchedChecks = props.watchedChecks;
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

    const defaultBranches = GuestDefaultBranchScope.of({
      organization: opened.organization,
      rules: await this.watchedChecks.rulesFor({ userId: target.connectedBy }),
      overrides: await this.watchedChecks.overridesFor({
        userId: target.connectedBy,
      }),
      failingRepositories: target.failingRepositories,
    });
    const query: GuestActivityQuery = {
      connectionId: target.connectionId,
      organization: opened.organization,
      token: opened.token,
      since: new Date(Date.now() - recentActivityRetentionMs).toISOString(),
    };
    if (defaultBranches !== undefined) {
      query.defaultBranches = defaultBranches;
    }
    const { viewerLogin, ...activity } = await this.feed.read(query);
    return {
      viewerLogin,
      records: ActivityRecords.from({ activity, viewerLogin }),
      releaseReads: ActivityRecords.releaseReads(activity),
      passedWorkflows: ActivityRecords.passedWorkflows(activity),
      truncated: activity.truncated,
      defaultBranchNotice: activity.defaultBranchNotice,
    };
  }
}
