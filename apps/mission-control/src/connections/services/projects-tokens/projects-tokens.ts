import {
  type InspectedProjectsToken,
  type ProjectsTokenInspector,
  ProjectsTokenRejectedError,
} from '@dash/integrations-core';

import type {
  ProjectsTokenSaved,
  ProjectsTokenStatus,
} from '#src/connections/contracts/projects-tokens.ts';
import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import {
  ProjectsTokenConnectionNotFoundError,
  ProjectsTokenRefusedError,
} from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { ProjectsTokenThrottle } from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';

const noToken: ProjectsTokenStatus = { set: false, lastFour: null, scopes: [] };

/**
 * The personal token added to a connection so Dash can read the Projects its personal
 * account owns, which an installed app can't. It belongs to the connection's workspace; in
 * any other it doesn't exist, and the routes decide who there may change it. A token is checked with the provider
 * before it is kept, and the web only ever learns whether one is set, its last four
 * characters and its scopes.
 */
export interface ProjectsTokens {
  /** Throws `ProjectsTokenConnectionNotFoundError` unless the workspace has the connection and its provider takes a token. */
  status(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<ProjectsTokenStatus>;
  /**
   * Checks the token with the provider and keeps it, replacing the connection's earlier one.
   * Throws `ProjectsTokenRefusedError` when the provider rejects it, it acts as another
   * account, it is fine-grained, or it can't read Projects; a token with more scopes than
   * needed is kept with a warning. Counts against the person's rate limit.
   */
  save(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
    token: string;
  }): Promise<ProjectsTokenSaved>;
  /** Deletes the token. Removing one that isn't there is not an error. Counts against the person's rate limit. */
  remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<ProjectsTokenStatus>;
}

export class VaultedProjectsTokens implements ProjectsTokens {
  private readonly connections: ConnectionRepository;
  private readonly vault: ProjectsTokenVault;
  private readonly inspectors: ReadonlyMap<string, ProjectsTokenInspector>;
  private readonly throttle: ProjectsTokenThrottle;

  constructor(props: {
    connections: ConnectionRepository;
    vault: ProjectsTokenVault;
    inspectors: ReadonlyMap<string, ProjectsTokenInspector>;
    throttle: ProjectsTokenThrottle;
  }) {
    this.connections = props.connections;
    this.vault = props.vault;
    this.inspectors = props.inspectors;
    this.throttle = props.throttle;
  }

  async status(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<ProjectsTokenStatus> {
    await this.owned(props);
    return this.describe(props);
  }

  async save(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
    token: string;
  }): Promise<ProjectsTokenSaved> {
    const { connection, inspector } = await this.owned(props);
    this.throttle.attempt({ userId: props.userId });
    if (connection.account.kind !== 'user') {
      throw new ProjectsTokenRefusedError({
        reason: 'organisation',
        message:
          'Only a personal account takes a Projects token. An organisation’s Projects are read through the app.',
      });
    }

    const inspected = await VaultedProjectsTokens.inspect({
      inspector,
      token: props.token,
    });
    VaultedProjectsTokens.requireUsable({ inspected, connection });

    await this.vault.hold({
      workspaceId: props.workspaceId,
      connectionId: props.connectionId,
      token: props.token,
      scopes: inspected.scopes,
    });
    return {
      ...(await this.describe(props)),
      warning: VaultedProjectsTokens.warn(inspected),
    };
  }

  async remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<ProjectsTokenStatus> {
    await this.owned(props);
    this.throttle.attempt({ userId: props.userId });
    await this.vault.discard(props);
    return noToken;
  }

  private async owned(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<{
    connection: OwnedConnection;
    inspector: ProjectsTokenInspector;
  }> {
    const connection = await this.connections.findOwnedBy(props);
    const inspector =
      connection === null
        ? undefined
        : this.inspectors.get(connection.provider);
    if (connection === null || inspector === undefined) {
      throw new ProjectsTokenConnectionNotFoundError({
        connectionId: props.connectionId,
      });
    }
    return { connection, inspector };
  }

  private async describe(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<ProjectsTokenStatus> {
    const held = await this.vault.describe(props);
    return held === null
      ? noToken
      : { set: true, lastFour: held.lastFour, scopes: [...held.scopes] };
  }

  private static async inspect(props: {
    inspector: ProjectsTokenInspector;
    token: string;
  }): Promise<InspectedProjectsToken> {
    try {
      return await props.inspector.inspect({ token: props.token });
    } catch (error) {
      if (error instanceof ProjectsTokenRejectedError) {
        throw new ProjectsTokenRefusedError({
          reason: 'rejected',
          message:
            'The provider rejected that token. Check that you copied all of it and that it hasn’t expired.',
        });
      }
      throw error;
    }
  }

  private static requireUsable(props: {
    inspected: InspectedProjectsToken;
    connection: OwnedConnection;
  }): void {
    const { inspected, connection } = props;
    if (inspected.kind === 'fine-grained') {
      throw new ProjectsTokenRefusedError({
        reason: 'fine-grained',
        message:
          'That is a fine-grained token, and the provider only lets a classic token read a personal account’s Projects. Create a classic token instead.',
      });
    }
    if (
      inspected.login.toLowerCase() !== connection.account.login.toLowerCase()
    ) {
      throw new ProjectsTokenRefusedError({
        reason: 'wrong-account',
        message: `That token belongs to ${inspected.login}, not ${connection.account.login}. Create it while signed in as ${connection.account.login}.`,
      });
    }
    if (!inspected.readsProjects) {
      throw new ProjectsTokenRefusedError({
        reason: 'missing-scope',
        message: `That token can’t read Projects. Create a classic token with the ${inspected.readScope} scope.`,
      });
    }
  }

  private static warn(inspected: InspectedProjectsToken): string | null {
    return inspected.broaderScopes.length === 0
      ? null
      : `This token can also use ${inspected.broaderScopes.join(', ')}. Dash only reads Projects with it, so a token with just ${inspected.readScope} is safer; consider replacing it.`;
  }
}
