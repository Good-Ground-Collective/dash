import {
  type FollowableProject,
  type FollowableProjectPage,
  type FollowableProjects,
  maxFollowedProjects,
  ProjectsTokenRejectedError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import type { GithubProjectFollowList } from '#src/connections/contracts/github-project-follows.ts';
import {
  GithubConnectionNotFoundError,
  GithubProjectFollowLimitError,
  GithubProjectsRateLimitedError,
  GithubProjectsUnreadableError,
} from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { GithubProjectFollowRepository } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';

/**
 * The GitHub Projects followed on each of a workspace's connections, and the list of Projects
 * to choose from. Dash reads only what is followed; a connection that follows nothing
 * reads nothing. Every call names a connection and its workspace; another
 * workspace's is not found.
 */
export interface GithubProjectFollows {
  /**
   * One page of the Projects the connection can read, most recently updated first. Throws
   * `GithubProjectsUnreadableError` for a personal account without a Projects token the
   * provider accepts, and `GithubProjectsRateLimitedError` when the provider's budget is spent.
   */
  available(props: {
    workspaceId: string;
    connectionId: string;
    after?: string | undefined;
  }): Promise<FollowableProjectPage>;
  list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<GithubProjectFollowList>;
  /** Follows the Project and answers everything followed on the connection. Throws `GithubProjectFollowLimitError` past `maxFollowedProjects`. */
  follow(props: {
    workspaceId: string;
    connectionId: string;
    project: FollowableProject;
  }): Promise<GithubProjectFollowList>;
  /** Stops following the Project and answers everything still followed. Not following it already is fine. */
  unfollow(props: {
    workspaceId: string;
    connectionId: string;
    projectId: string;
  }): Promise<GithubProjectFollowList>;
}

export class OwnedGithubProjectFollows implements GithubProjectFollows {
  private readonly connections: ConnectionRepository;
  private readonly follows: GithubProjectFollowRepository;
  private readonly projects: FollowableProjects;
  private readonly projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;

  constructor(props: {
    connections: ConnectionRepository;
    follows: GithubProjectFollowRepository;
    projects: FollowableProjects;
    /** Opens a personal account's Projects token. Null when tokens are off, so a personal account's Projects can't be listed. */
    projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
  }) {
    this.connections = props.connections;
    this.follows = props.follows;
    this.projects = props.projects;
    this.projectsTokens = props.projectsTokens;
  }

  async available(props: {
    workspaceId: string;
    connectionId: string;
    after?: string | undefined;
  }): Promise<FollowableProjectPage> {
    const connection = await this.owned(props);
    const projectsToken = await this.projectsTokenOf(connection);

    try {
      return await this.projects.list({
        installationId: connection.installationId,
        account: connection.account,
        projectsToken: projectsToken ?? undefined,
        after: props.after,
      });
    } catch (error) {
      if (error instanceof ProjectsTokenRejectedError) {
        throw new GithubProjectsUnreadableError({
          message:
            'Your Projects token was rejected; add a new one in Settings › GitHub',
          cause: error,
        });
      }
      if (error instanceof TrackerRateLimitedError) {
        throw new GithubProjectsRateLimitedError({
          resetAt: error.resetAt,
          cause: error,
        });
      }
      throw error;
    }
  }

  async list(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<GithubProjectFollowList> {
    await this.owned(props);
    return this.followed(props.connectionId);
  }

  async follow(props: {
    workspaceId: string;
    connectionId: string;
    project: FollowableProject;
  }): Promise<GithubProjectFollowList> {
    await this.owned(props);
    const known = await this.follows.idsOf({
      connectionId: props.connectionId,
    });
    if (
      known.length >= maxFollowedProjects &&
      !known.includes(props.project.id)
    ) {
      throw new GithubProjectFollowLimitError({ limit: maxFollowedProjects });
    }

    await this.follows.follow({
      connectionId: props.connectionId,
      project: props.project,
    });
    return this.followed(props.connectionId);
  }

  async unfollow(props: {
    workspaceId: string;
    connectionId: string;
    projectId: string;
  }): Promise<GithubProjectFollowList> {
    await this.owned(props);
    await this.follows.unfollow({
      connectionId: props.connectionId,
      projectId: props.projectId,
    });
    return this.followed(props.connectionId);
  }

  private async followed(
    connectionId: string,
  ): Promise<GithubProjectFollowList> {
    return { follows: await this.follows.list({ connectionId }) };
  }

  private async owned(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<OwnedConnection> {
    const connection = await this.connections.findOwnedBy(props);
    if (connection === null || connection.provider !== 'github') {
      throw new GithubConnectionNotFoundError({
        connectionId: props.connectionId,
      });
    }
    return connection;
  }

  /** Null for an organisation, which the app reads alone. Throws when a personal account has no token that opens. */
  private async projectsTokenOf(
    connection: OwnedConnection,
  ): Promise<string | null> {
    if (connection.account.kind !== 'user') {
      return null;
    }
    const token =
      this.projectsTokens === null
        ? null
        : await this.projectsTokens.open({ connectionId: connection.id });
    if (token === null) {
      throw new GithubProjectsUnreadableError({
        message:
          'GitHub doesn’t let apps read a personal account’s Projects. Add a Projects token in Settings › GitHub to choose from them.',
      });
    }
    return token;
  }
}
