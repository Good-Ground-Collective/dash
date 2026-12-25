import {
  type FollowableWork,
  type FollowableWorkSearch,
  SiteCredentialsRejectedError,
  SiteUnavailableError,
} from '@dash/integrations-core';

import type {
  JiraFollowList,
  JiraFollowMatches,
} from '#src/connections/contracts/jira-follows.ts';
import {
  JiraSiteNotFoundError,
  JiraSiteRefusedError,
  JiraSiteUnavailableError,
} from '#src/connections/errors.ts';
import type { JiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';

/**
 * The ideas and epics followed on each of a workspace's Jira sites, and the search that
 * finds them. Dash reads only what is followed, with the children of each epic. Every call
 * names a site and its workspace; another workspace's site is not found.
 */
export interface JiraSiteFollows {
  list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<JiraFollowList>;
  /**
   * Searches the site's ideas and epics by key or words of the summary, with the site's
   * stored token. Throws `JiraSiteRefusedError` when Atlassian refuses the token or Dash can no
   * longer open it, and `JiraSiteUnavailableError` when Atlassian gives no usable answer.
   */
  search(props: {
    workspaceId: string;
    connectionId: string;
    text: string;
  }): Promise<JiraFollowMatches>;
  /** Follows the work and answers everything followed on the site. */
  follow(props: {
    workspaceId: string;
    connectionId: string;
    work: FollowableWork;
  }): Promise<JiraFollowList>;
  /** Stops following the key and answers everything still followed on the site. Not following it already is fine. */
  unfollow(props: {
    workspaceId: string;
    connectionId: string;
    key: string;
  }): Promise<JiraFollowList>;
}

export class VaultedJiraSiteFollows implements JiraSiteFollows {
  private readonly vault: JiraSiteVault;
  private readonly follows: JiraFollowRepository;
  private readonly finder: FollowableWorkSearch;

  constructor(props: {
    vault: JiraSiteVault;
    follows: JiraFollowRepository;
    finder: FollowableWorkSearch;
  }) {
    this.vault = props.vault;
    this.follows = props.follows;
    this.finder = props.finder;
  }

  async list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<JiraFollowList> {
    await this.owned(props);
    return this.followed(props.connectionId);
  }

  async search(props: {
    workspaceId: string;
    connectionId: string;
    text: string;
  }): Promise<JiraFollowMatches> {
    const site = await this.owned(props);
    const opened = await this.vault.open({ connectionId: props.connectionId });
    if (opened === null) {
      throw new JiraSiteRefusedError({
        reason: 'bad-credentials',
        message: `Dash can’t read the stored token for ${site.site} any more. Remove the site and add it again.`,
      });
    }

    try {
      return {
        matches: await this.finder.find({ ...opened, text: props.text }),
      };
    } catch (error) {
      if (error instanceof SiteCredentialsRejectedError) {
        throw new JiraSiteRefusedError({
          reason: 'bad-credentials',
          message: `Atlassian rejected the token for ${site.site}. Remove the site and add it again with a new token.`,
        });
      }
      if (error instanceof SiteUnavailableError) {
        throw new JiraSiteUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  async follow(props: {
    workspaceId: string;
    connectionId: string;
    work: FollowableWork;
  }): Promise<JiraFollowList> {
    await this.owned(props);
    await this.follows.follow({
      connectionId: props.connectionId,
      work: props.work,
    });
    return this.followed(props.connectionId);
  }

  async unfollow(props: {
    workspaceId: string;
    connectionId: string;
    key: string;
  }): Promise<JiraFollowList> {
    await this.owned(props);
    await this.follows.unfollow({
      connectionId: props.connectionId,
      key: props.key,
    });
    return this.followed(props.connectionId);
  }

  private async followed(connectionId: string): Promise<JiraFollowList> {
    return { follows: await this.follows.list({ connectionId }) };
  }

  private async owned(props: { workspaceId: string; connectionId: string }) {
    const sites = await this.vault.list({ workspaceId: props.workspaceId });
    const site = sites.find(
      ({ connectionId }) => connectionId === props.connectionId,
    );
    if (site === undefined) {
      throw new JiraSiteNotFoundError({ connectionId: props.connectionId });
    }
    return site;
  }
}
