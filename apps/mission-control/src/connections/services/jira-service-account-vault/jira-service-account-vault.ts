import { z } from 'zod';

import { JiraServiceAccountSecretUnreadableError } from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import type { JiraServiceAccountRefusal } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import { SealedTokenError } from '#src/connections/errors.ts';
import type {
  JiraServiceAccountCheck,
  JiraServiceAccountKey,
  JiraServiceAccountRepository,
  NewJiraServiceAccount,
  StoredJiraServiceAccount,
} from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import type { TokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

/** An access token in the clear, for reading and writing Jira and for nothing else. */
export interface JiraServiceAccountToken {
  accessToken: string;
  expiresAt: Date;
}

/** Keeps each service account's secret and login sealed at rest. */
export interface JiraServiceAccountVault {
  find(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraServiceAccount | null>;
  /** The workspace's accounts, by site address. */
  list(props: { workspaceId: string }): Promise<StoredJiraServiceAccount[]>;
  /** Seals and stores the account as the site's, in place of any other. */
  hold(
    account: Omit<
      NewJiraServiceAccount,
      'id' | 'sealedSecret' | 'sealedAccessToken' | 'accessTokenExpiresAt'
    > & { clientSecret: string; token: JiraServiceAccountToken },
  ): Promise<void>;
  /** Throws `JiraServiceAccountSecretUnreadableError` when the secret no longer opens. */
  secret(account: StoredJiraServiceAccount): string;
  /**
   * Whether the account's sealed secret still opens, false where `secret` would throw
   * `JiraServiceAccountSecretUnreadableError`.
   */
  secretOpens(account: StoredJiraServiceAccount): boolean;
  /** The kept login, or null when it no longer opens. */
  token(account: StoredJiraServiceAccount): JiraServiceAccountToken | null;
  /** False when the account was replaced or removed. */
  keepLogin(
    props: JiraServiceAccountKey & {
      token: JiraServiceAccountToken;
      checked?: JiraServiceAccountCheck;
    },
  ): Promise<boolean>;
  /**
   * Takes the turn to try a broken account, unless any instance took it within `pauseMs`.
   * False then, and when the account is gone or no longer broken.
   */
  claimRetry(
    props: JiraServiceAccountKey & { pauseMs: number },
  ): Promise<boolean>;
  /** False when the account was replaced or removed. */
  markBroken(
    props: JiraServiceAccountKey & { reason: JiraServiceAccountRefusal },
  ): Promise<boolean>;
  /** False when the workspace keeps none for the site. */
  discard(props: { workspaceId: string; site: string }): Promise<boolean>;
}

const sealedJiraServiceAccountVaultPropsSchema = z.object({
  accounts: z.custom<JiraServiceAccountRepository>(),
  cipher: z.custom<TokenCipher>(),
});

/** Secrets and logins sealed with the Jira token secret, bound to their account so a sealed value can't be moved to another. */
export class SealedJiraServiceAccountVault implements JiraServiceAccountVault {
  private readonly accounts: JiraServiceAccountRepository;
  private readonly cipher: TokenCipher;

  constructor(props: z.input<typeof sealedJiraServiceAccountVaultPropsSchema>) {
    const parsed = sealedJiraServiceAccountVaultPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.cipher = parsed.cipher;
  }

  async find(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraServiceAccount | null> {
    return this.accounts.find(props);
  }

  async list(props: {
    workspaceId: string;
  }): Promise<StoredJiraServiceAccount[]> {
    return this.accounts.list(props);
  }

  async hold(
    account: Parameters<JiraServiceAccountVault['hold']>[0],
  ): Promise<void> {
    const { clientSecret, token, ...kept } = account;
    const id = crypto.randomUUID();
    await this.accounts.replace({
      ...kept,
      id,
      sealedSecret: this.cipher.seal({
        plaintext: clientSecret,
        context: SealedJiraServiceAccountVault.context(id, 'secret'),
      }),
      sealedAccessToken: this.sealedToken(id, token),
      accessTokenExpiresAt: token.expiresAt,
    });
  }

  secret(account: StoredJiraServiceAccount): string {
    const secret = this.openedSecret(account);
    if (secret === null) {
      throw new JiraServiceAccountSecretUnreadableError();
    }
    return secret;
  }

  secretOpens(account: StoredJiraServiceAccount): boolean {
    return this.openedSecret(account) !== null;
  }

  token(account: StoredJiraServiceAccount): JiraServiceAccountToken | null {
    const accessToken = this.opened(
      account.sealedAccessToken,
      SealedJiraServiceAccountVault.context(account.id, 'login'),
    );
    return accessToken === null
      ? null
      : { accessToken, expiresAt: account.accessTokenExpiresAt };
  }

  async keepLogin(
    props: JiraServiceAccountKey & {
      token: JiraServiceAccountToken;
      checked?: JiraServiceAccountCheck;
    },
  ): Promise<boolean> {
    const { token, ...kept } = props;
    return this.accounts.keepLogin({
      ...kept,
      sealedAccessToken: this.sealedToken(props.id, token),
      accessTokenExpiresAt: token.expiresAt,
    });
  }

  async claimRetry(
    props: JiraServiceAccountKey & { pauseMs: number },
  ): Promise<boolean> {
    const { pauseMs, ...key } = props;
    const at = new Date();
    return this.accounts.claimRetry({
      ...key,
      at,
      before: new Date(at.getTime() - pauseMs),
    });
  }

  async markBroken(
    props: JiraServiceAccountKey & { reason: JiraServiceAccountRefusal },
  ): Promise<boolean> {
    return this.accounts.markBroken({ ...props, at: new Date() });
  }

  async discard(props: {
    workspaceId: string;
    site: string;
  }): Promise<boolean> {
    return this.accounts.remove(props);
  }

  private sealedToken(id: string, token: JiraServiceAccountToken): string {
    return this.cipher.seal({
      plaintext: token.accessToken,
      context: SealedJiraServiceAccountVault.context(id, 'login'),
    });
  }

  private openedSecret(account: StoredJiraServiceAccount): string | null {
    return this.opened(
      account.sealedSecret,
      SealedJiraServiceAccountVault.context(account.id, 'secret'),
    );
  }

  private opened(sealed: string, context: string): string | null {
    try {
      return this.cipher.open({ sealed, context });
    } catch (error) {
      if (error instanceof SealedTokenError) {
        return null;
      }
      throw error;
    }
  }

  private static context(id: string, part: 'secret' | 'login'): string {
    return `${id}:jira-service-account:${part}`;
  }
}
