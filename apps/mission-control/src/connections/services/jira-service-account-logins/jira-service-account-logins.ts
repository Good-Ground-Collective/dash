import type { IntegrationRegistry } from '@dash/integrations-core';
import { z } from 'zod';

import {
  JiraServiceAccountNotFoundError,
  JiraServiceAccountRefusedError,
  JiraServiceAccountUnavailableError,
} from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import { AgentLoginLifetime } from '#src/connections/definitions/agent-login-lifetime/agent-login-lifetime.ts';
import type { StoredJiraServiceAccount } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import {
  AtlassianJiraServiceAccountProbe,
  type JiraServiceAccountProbe,
} from '#src/connections/services/jira-service-account-probe/jira-service-account-probe.ts';
import type {
  JiraServiceAccountToken,
  JiraServiceAccountVault,
} from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';

const renewWhenLeftMs = 15 * 60 * 1000;
const brokenRetryPauseMs = 5 * 60 * 1000;

/** A service account's login for one site, for reading and writing Jira and for nothing else. */
export interface JiraServiceAccountLogin extends JiraServiceAccountToken {
  site: string;
  cloudId: string;
  /** Where requests that carry the access token go. */
  baseUrl: string;
}

type Renewal = Pick<
  Parameters<JiraServiceAccountVault['keepLogin']>[0],
  'token' | 'checked'
>;

export interface JiraServiceAccountLogins {
  /**
   * A login of the workspace's service account for the site, renewed with a sign-in once it has
   * 15 minutes left, and never one with less than `AgentLoginLifetime` asks. A broken account
   * is tried at most once every 5 minutes across instances: signed in afresh and checked
   * against the site, and only when both work is it no longer broken and a login given.
   * Throws `JiraServiceAccountNotFoundError` when there is no account,
   * `JiraServiceAccountRefusedError` when Atlassian refuses it, which marks it broken, and
   * while a broken one waits for its next try, `JiraServiceAccountUnavailableError` when
   * Atlassian gives no login that lasts long enough and no kept one does, and
   * `JiraServiceAccountSecretUnreadableError` when a renewal can't open the stored secret.
   */
  login(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraServiceAccountLogin>;
}

const renewingJiraServiceAccountLoginsPropsSchema = z.object({
  vault: z.custom<JiraServiceAccountVault>(),
  probe: z.custom<JiraServiceAccountProbe>(),
});

/** Renewals in progress are shared in memory, so another instance may renew the same account too. */
export class RenewingJiraServiceAccountLogins implements JiraServiceAccountLogins {
  private readonly vault: JiraServiceAccountVault;
  private readonly probe: JiraServiceAccountProbe;
  private readonly renewing = new Map<
    string,
    Promise<JiraServiceAccountLogin | null>
  >();

  constructor(
    props: z.input<typeof renewingJiraServiceAccountLoginsPropsSchema>,
  ) {
    const parsed = renewingJiraServiceAccountLoginsPropsSchema.parse(props);
    this.vault = parsed.vault;
    this.probe = parsed.probe;
  }

  async login(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraServiceAccountLogin> {
    const account = await this.vault.find(props);
    if (account === null) {
      throw new JiraServiceAccountNotFoundError({ site: props.site });
    }
    const kept = account.broken === null ? this.vault.token(account) : null;
    if (kept !== null && this.lasts(kept, renewWhenLeftMs)) {
      return RenewingJiraServiceAccountLogins.of(account, kept);
    }

    const renewed = await this.shared(account, kept);
    return renewed ?? this.login(props);
  }

  private async shared(
    account: StoredJiraServiceAccount,
    kept: JiraServiceAccountToken | null,
  ): Promise<JiraServiceAccountLogin | null> {
    const running = this.renewing.get(account.id);
    if (running !== undefined) {
      return running;
    }
    const renewal = this.renew(account, kept).finally(() =>
      this.renewing.delete(account.id),
    );
    this.renewing.set(account.id, renewal);
    return renewal;
  }

  /** Null when the account changed meanwhile, so it has to be read again. */
  private async renew(
    account: StoredJiraServiceAccount,
    kept: JiraServiceAccountToken | null,
  ): Promise<JiraServiceAccountLogin | null> {
    const key = { workspaceId: account.workspaceId, id: account.id };
    const clientSecret = this.vault.secret(account);
    if (
      account.broken !== null &&
      !(await this.vault.claimRetry({ ...key, pauseMs: brokenRetryPauseMs }))
    ) {
      return this.waiting(account);
    }

    let renewal: Renewal;
    try {
      renewal = await this.obtain(account, clientSecret);
    } catch (error) {
      if (error instanceof JiraServiceAccountRefusedError) {
        const marked = await this.vault.markBroken({
          ...key,
          reason: error.reason,
        });
        if (!marked) {
          return null;
        }
      }
      if (
        error instanceof JiraServiceAccountUnavailableError &&
        kept !== null &&
        AgentLoginLifetime.enough(kept.expiresAt)
      ) {
        return RenewingJiraServiceAccountLogins.of(account, kept);
      }
      throw error;
    }

    const stored = await this.vault.keepLogin({ ...key, ...renewal });
    if (!stored) {
      return null;
    }
    if (!AgentLoginLifetime.enough(renewal.token.expiresAt)) {
      throw new JiraServiceAccountUnavailableError();
    }
    return RenewingJiraServiceAccountLogins.of(account, renewal.token);
  }

  /** Throws the reason a broken account keeps. Null when it is no longer that broken account. */
  private async waiting(account: StoredJiraServiceAccount): Promise<null> {
    const current = await this.vault.find(account);
    if (current?.id === account.id && current.broken !== null) {
      throw new JiraServiceAccountRefusedError({
        reason: current.broken.reason,
      });
    }
    return null;
  }

  /** A broken account has to pass the site check too, since Atlassian may sign in one that can't reach the site. */
  private async obtain(
    account: StoredJiraServiceAccount,
    clientSecret: string,
  ): Promise<Renewal> {
    const { clientId, site, cloudId, baseUrl } = account;
    if (account.broken === null) {
      return { token: await this.probe.signIn({ clientId, clientSecret }) };
    }
    return this.probe.verify({
      clientId,
      clientSecret,
      site,
      cloudId,
      baseUrl,
    });
  }

  private lasts(token: JiraServiceAccountToken, forMs: number): boolean {
    return token.expiresAt.getTime() - Date.now() > forMs;
  }

  /** Null without a vault, or when no provider signs in service accounts. */
  static offered(props: {
    registry: IntegrationRegistry;
    vault: JiraServiceAccountVault | null;
  }): RenewingJiraServiceAccountLogins | null {
    const probe = AtlassianJiraServiceAccountProbe.offered(props.registry);
    return props.vault === null || probe === null
      ? null
      : new RenewingJiraServiceAccountLogins({ vault: props.vault, probe });
  }

  private static of(
    account: StoredJiraServiceAccount,
    token: JiraServiceAccountToken,
  ): JiraServiceAccountLogin {
    const { site, cloudId, baseUrl } = account;
    return { site, cloudId, baseUrl, ...token };
  }
}
