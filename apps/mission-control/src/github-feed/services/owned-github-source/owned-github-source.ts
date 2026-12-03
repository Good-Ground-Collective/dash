import type { ActivityFeed } from '@dash/integrations-core';

import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type {
  GithubSnapshot,
  GithubSource,
  GithubSyncTarget,
} from '#src/github-feed/contracts/github-source.ts';
import {
  ConnectionNotReadableError,
  ConnectorUnknownError,
  ViewerNotLinkedError,
} from '#src/github-feed/errors.ts';
import {
  activeRepositoryWindowMs,
  recentActivityRetentionMs,
} from '#src/github-feed/definitions/feed-retention/feed-retention.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

/**
 * Reads `owned` connections through the App's installation, for the person who connected
 * them: their linked GitHub login decides whose reviews, pull requests and issues count.
 * Repositories in the account the person watches, and those whose default branch last read
 * as failing, are read whatever their activity.
 */
export class OwnedGithubSource implements GithubSource {
  readonly kind = 'owned';
  private readonly feed: ActivityFeed;
  private readonly linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
  private readonly watchedChecks: Pick<WatchedChecksRepository, 'overridesFor'>;
  private readonly reviewBotLogin: string;

  constructor(props: {
    feed: ActivityFeed;
    linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
    watchedChecks: Pick<WatchedChecksRepository, 'overridesFor'>;
    reviewBotLogin: string;
  }) {
    this.feed = props.feed;
    this.linkedAccounts = props.linkedAccounts;
    this.watchedChecks = props.watchedChecks;
    this.reviewBotLogin = props.reviewBotLogin;
  }

  async read(target: GithubSyncTarget): Promise<GithubSnapshot> {
    if (target.installationId === null) {
      throw new ConnectionNotReadableError({
        connectionId: target.connectionId,
      });
    }
    if (target.connectedBy === null) {
      throw new ConnectorUnknownError({ connectionId: target.connectionId });
    }
    const linked = await this.linkedAccounts.find({
      userId: target.connectedBy,
      provider: 'github',
    });
    if (linked === null) {
      throw new ViewerNotLinkedError();
    }

    const viewerLogin = linked.account.login;
    const watchedRepositories = await this.watchedRepositories({
      userId: target.connectedBy,
      accountLogin: target.account.login,
    });
    const activity = await this.feed.read({
      installationId: target.installationId,
      account: target.account,
      viewerLogin,
      activeSince: new Date(
        Date.now() - activeRepositoryWindowMs,
      ).toISOString(),
      since: new Date(Date.now() - recentActivityRetentionMs).toISOString(),
      watchedRepositories,
      failingRepositories: target.failingRepositories,
    });
    const snapshot: GithubSnapshot = {
      viewerLogin,
      records: ActivityRecords.from({
        activity,
        viewerLogin,
        reviewBotLogin: this.reviewBotLogin,
      }),
      releaseReads: ActivityRecords.releaseReads(activity),
      passedWorkflows: ActivityRecords.passedWorkflows(activity),
      truncated: activity.truncated,
    };
    if (activity.cost !== undefined) {
      snapshot.cost = activity.cost;
    }
    if (activity.readAgainAfter !== undefined) {
      snapshot.readAgainAfter = activity.readAgainAfter;
    }
    return snapshot;
  }

  private async watchedRepositories(props: {
    userId: string;
    accountLogin: string;
  }): Promise<string[]> {
    const owner = props.accountLogin.toLowerCase();
    const overrides = await this.watchedChecks.overridesFor({
      userId: props.userId,
    });
    return [
      ...new Set(
        overrides
          .filter(
            ({ mode, repository }) =>
              mode === 'watch' &&
              repository.split('/')[0]?.toLowerCase() === owner,
          )
          .map(({ repository }) => repository),
      ),
    ];
  }
}
