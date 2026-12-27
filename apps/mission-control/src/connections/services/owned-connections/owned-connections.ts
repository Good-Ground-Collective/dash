import {
  type ConnectedAccount,
  type ConnectFlow,
  GrantRevokedError,
  type UserGrant,
} from '@dash/integrations-core';

import type { OwnedConnection } from '#src/connections/contracts/connections.ts';
import {
  AccountLinkedElsewhereError,
  AccountNotLinkedError,
  GithubAuthorizeAgainError,
  InstallationNotYoursError,
  SealedTokenError,
} from '#src/connections/errors.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type {
  LinkedAccountRepository,
  StoredLinkedAccount,
} from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** Refresh a little early, so a token doesn't expire mid-request. */
const expirySkewMilliseconds = 60_000;

interface PendingGrant {
  minimumLifetimeMs: number;
  grant: Promise<UserGrant | null>;
}

/**
 * One provider's `owned` connections: links a person to their provider account, records the
 * installations they can manage, and keeps their token fresh for reads made as them.
 */
export class OwnedConnections {
  readonly provider: string;
  private readonly flow: ConnectFlow;
  private readonly connections: ConnectionRepository;
  private readonly linkedAccounts: LinkedAccountRepository;
  private readonly cipher: TokenCipher;
  /** The refresh under way for each person, so concurrent requests spend a refresh token once. */
  private readonly refreshing = new Map<string, PendingGrant>();

  constructor(props: {
    provider: string;
    flow: ConnectFlow;
    connections: ConnectionRepository;
    linkedAccounts: LinkedAccountRepository;
    cipher: TokenCipher;
  }) {
    this.provider = props.provider;
    this.flow = props.flow;
    this.connections = props.connections;
    this.linkedAccounts = props.linkedAccounts;
    this.cipher = props.cipher;
  }

  /** Exchanges the authorization code and links the provider account to `userId`. */
  async link(props: {
    userId: string;
    code: string;
    redirectUrl: string;
  }): Promise<ConnectedAccount> {
    const { account, grant } = await this.flow.authorizeUser(props);
    const owner = await this.linkedAccounts.findOwner({
      provider: this.provider,
      externalId: account.externalId,
    });
    if (owner !== null && owner !== props.userId) {
      throw new AccountLinkedElsewhereError({ login: account.login });
    }
    await this.save({ userId: props.userId, account, grant });
    return account;
  }

  async linkedAccount(props: {
    userId: string;
  }): Promise<ConnectedAccount | null> {
    const linked = await this.linkedAccounts.find({
      userId: props.userId,
      provider: this.provider,
    });
    return linked?.account ?? null;
  }

  /**
   * The person's token, refreshed first when it has expired, or when it has less than
   * `minimumLifetimeMs` left. Null when they haven't linked an account or must authorize again, as
   * when the provider refuses the refresh token, and when no token with that long left can be had.
   * Refreshes for one person run one at a time in this process, and only calls that ask for the
   * same minimum share an answer; a refresh token spent by another process comes back refused,
   * which also means authorizing again.
   */
  async userGrant(props: {
    userId: string;
    minimumLifetimeMs?: number;
  }): Promise<UserGrant | null> {
    const { userId, minimumLifetimeMs = 0 } = props;
    let pending = this.refreshing.get(userId);
    while (pending !== undefined) {
      if (pending.minimumLifetimeMs === minimumLifetimeMs) {
        return pending.grant;
      }
      await Promise.allSettled([pending.grant]);
      pending = this.refreshing.get(userId);
    }

    const grant = this.currentGrant({ userId, minimumLifetimeMs }).finally(
      () => {
        this.refreshing.delete(userId);
      },
    );
    this.refreshing.set(userId, { minimumLifetimeMs, grant });
    return grant;
  }

  /**
   * Runs `read` with the person's access token. Null when they haven't authorized the app,
   * or the provider refuses their grant, so the only way on is to authorize again.
   */
  async readAsPerson<T>(props: {
    userId: string;
    read: (accessToken: string) => Promise<T>;
  }): Promise<T | null> {
    const grant = await this.userGrant(props);
    if (grant === null) {
      return null;
    }

    try {
      return await props.read(grant.accessToken);
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        return null;
      }
      throw error;
    }
  }

  /**
   * GitHub-only: GitHub is the only provider with a connect flow, and `GithubAuthorizeAgainError`
   * with its `GITHUB_AUTHORIZE_AGAIN` code is the web contract for the GitHub review path.
   *
   * Runs `write` with the person's access token, so the write is theirs. Unlike `readAsPerson`
   * it never answers null: a person who hasn't authorized the app, or whose grant the provider
   * revokes during the write, gets `GithubAuthorizeAgainError`. Any other failure passes through.
   */
  async writeAsPerson<T>(props: {
    userId: string;
    write: (accessToken: string) => Promise<T>;
  }): Promise<T> {
    const grant = await this.userGrant(props);
    if (grant === null) {
      throw new GithubAuthorizeAgainError();
    }

    try {
      return await props.write(grant.accessToken);
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        throw new GithubAuthorizeAgainError({ cause: error });
      }
      throw error;
    }
  }

  /**
   * Records an installation as the workspace's `owned` connection, after checking that the
   * person's own token can see it, so a forged callback can't attach someone else's
   * installation. Rejects with `InstallationInOtherWorkspaceError` when another workspace has it.
   */
  async recordInstallation(props: {
    userId: string;
    workspaceId: string;
    installationId: string;
  }): Promise<OwnedConnection> {
    const grant = await this.userGrant({ userId: props.userId });
    if (grant === null) {
      throw new AccountNotLinkedError({ provider: this.provider });
    }
    const theirs = await this.installationIdsOf(grant);
    if (!theirs.includes(props.installationId)) {
      throw new InstallationNotYoursError({
        installationId: props.installationId,
      });
    }

    const installation = await this.flow.getInstallation({
      installationId: props.installationId,
    });
    return this.connections.saveOwned({
      provider: this.provider,
      workspaceId: props.workspaceId,
      connectedBy: props.userId,
      installation,
    });
  }

  async list(props: { workspaceId: string }): Promise<OwnedConnection[]> {
    return this.connections.listOwned({
      provider: this.provider,
      workspaceId: props.workspaceId,
    });
  }

  private async currentGrant(props: {
    userId: string;
    minimumLifetimeMs: number;
  }): Promise<UserGrant | null> {
    const linked = await this.linkedAccounts.find({
      userId: props.userId,
      provider: this.provider,
    });
    if (linked === null) {
      return null;
    }

    const grant = this.open(linked);
    if (grant === null) {
      return null;
    }
    const { minimumLifetimeMs } = props;
    if (!this.expired(grant.accessTokenExpiresAt, minimumLifetimeMs)) {
      return grant;
    }
    if (
      grant.refreshToken === null ||
      this.expired(grant.refreshTokenExpiresAt)
    ) {
      return null;
    }
    const refreshed = await this.refresh({ refreshToken: grant.refreshToken });
    if (refreshed === null) {
      return null;
    }
    await this.save({
      userId: props.userId,
      account: linked.account,
      grant: refreshed,
    });
    const tooShort =
      minimumLifetimeMs > 0 &&
      this.expired(refreshed.accessTokenExpiresAt, minimumLifetimeMs);
    return tooShort ? null : refreshed;
  }

  private async refresh(props: {
    refreshToken: string;
  }): Promise<UserGrant | null> {
    try {
      return await this.flow.refreshGrant(props);
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        return null;
      }
      throw error;
    }
  }

  private async installationIdsOf(
    grant: UserGrant,
  ): Promise<readonly string[]> {
    try {
      return await this.flow.listUserInstallationIds({
        accessToken: grant.accessToken,
      });
    } catch (error) {
      if (error instanceof GrantRevokedError) {
        throw new AccountNotLinkedError({ provider: this.provider });
      }
      throw error;
    }
  }

  private async save(props: {
    userId: string;
    account: ConnectedAccount;
    grant: UserGrant;
  }): Promise<void> {
    const { userId, account, grant } = props;
    await this.linkedAccounts.save({
      userId,
      account,
      sealedAccessToken: this.cipher.seal({
        plaintext: grant.accessToken,
        context: this.context({ userId, column: 'access' }),
      }),
      accessTokenExpiresAt: grant.accessTokenExpiresAt,
      sealedRefreshToken:
        grant.refreshToken === null
          ? null
          : this.cipher.seal({
              plaintext: grant.refreshToken,
              context: this.context({ userId, column: 'refresh' }),
            }),
      refreshTokenExpiresAt: grant.refreshTokenExpiresAt,
    });
  }

  /** Null when the tokens no longer open, as after the auth secret rotates: the person authorizes again. */
  private open(linked: StoredLinkedAccount): UserGrant | null {
    const { userId } = linked;
    try {
      return this.openGrant({ linked, userId });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private openGrant(props: {
    linked: StoredLinkedAccount;
    userId: string;
  }): UserGrant {
    const { linked, userId } = props;
    return {
      accessToken: this.cipher.open({
        sealed: linked.sealedAccessToken,
        context: this.context({ userId, column: 'access' }),
      }),
      accessTokenExpiresAt: linked.accessTokenExpiresAt,
      refreshToken:
        linked.sealedRefreshToken === null
          ? null
          : this.cipher.open({
              sealed: linked.sealedRefreshToken,
              context: this.context({ userId, column: 'refresh' }),
            }),
      refreshTokenExpiresAt: linked.refreshTokenExpiresAt,
    };
  }

  private context(props: {
    userId: string;
    column: 'access' | 'refresh';
  }): string {
    return `${props.userId}:${this.provider}:${props.column}`;
  }

  /** Whether the token ends within the skew, or has less than the caller's minimum left. */
  private expired(expiresAt: string | null, minimumLifetimeMs = 0): boolean {
    if (expiresAt === null) {
      return false;
    }
    const leftMs = new Date(expiresAt).getTime() - Date.now();
    return leftMs <= expirySkewMilliseconds || leftMs < minimumLifetimeMs;
  }
}
