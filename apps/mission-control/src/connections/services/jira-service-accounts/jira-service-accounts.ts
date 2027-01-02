import { z } from 'zod';

import {
  JiraServiceAccountNotFoundError,
  JiraServiceAccountRefusedError,
  JiraServiceAccountSiteNotFoundError,
} from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import type { JiraServiceAccountState } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import type { StoredJiraServiceAccount } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import type { JiraServiceAccountProbe } from '#src/connections/services/jira-service-account-probe/jira-service-account-probe.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';

/** A site of a person's active workspace, and that person. */
export interface JiraServiceAccountChange {
  userId: string;
  workspaceId: string;
  site: string;
}

/**
 * The service account a workspace keeps for each of its Jira sites. Every method throws
 * `JiraServiceAccountSiteNotFoundError` for a site the workspace has not connected, except
 * that an account kept for a site since removed can still be seen and removed. The changes
 * count against the person's rate limit.
 */
export interface JiraServiceAccounts {
  view(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraServiceAccountState>;
  /**
   * Checks the account with Atlassian and keeps it in place of the site's other one. Keeps
   * nothing when it throws `JiraServiceAccountRefusedError` or
   * `JiraServiceAccountUnavailableError`.
   */
  add(
    props: JiraServiceAccountChange & {
      clientId: string;
      clientSecret: string;
    },
  ): Promise<JiraServiceAccountState>;
  /**
   * Signs in with the stored secret and checks again. A refused account is answered as broken.
   * Throws `JiraServiceAccountUnavailableError`, which changes nothing,
   * `JiraServiceAccountNotFoundError` and `JiraServiceAccountSecretUnreadableError`.
   */
  check(props: JiraServiceAccountChange): Promise<JiraServiceAccountState>;
  /** Throws `JiraServiceAccountNotFoundError` when there is none. */
  remove(props: JiraServiceAccountChange): Promise<JiraServiceAccountState>;
}

const vaultedJiraServiceAccountsPropsSchema = z.object({
  sites: z.custom<JiraSiteVault>(),
  vault: z.custom<JiraServiceAccountVault>(),
  probe: z.custom<JiraServiceAccountProbe>(),
  throttle: z.custom<JiraSiteThrottle>(),
});

export class VaultedJiraServiceAccounts implements JiraServiceAccounts {
  private readonly sites: JiraSiteVault;
  private readonly vault: JiraServiceAccountVault;
  private readonly probe: JiraServiceAccountProbe;
  private readonly throttle: JiraSiteThrottle;

  constructor(props: z.input<typeof vaultedJiraServiceAccountsPropsSchema>) {
    const parsed = vaultedJiraServiceAccountsPropsSchema.parse(props);
    this.sites = parsed.sites;
    this.vault = parsed.vault;
    this.probe = parsed.probe;
    this.throttle = parsed.throttle;
  }

  async view(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraServiceAccountState> {
    const account = await this.vault.find(props);
    if (account === null) {
      await this.requireSite(props);
    }
    return VaultedJiraServiceAccounts.shown(account);
  }

  async add(
    props: JiraServiceAccountChange & {
      clientId: string;
      clientSecret: string;
    },
  ): Promise<JiraServiceAccountState> {
    await this.requireSite(props);
    this.throttle.attempt({ userId: props.userId });
    const { workspaceId, site, clientId, clientSecret } = props;

    const cloud = await this.probe.locate({ site });
    const token = await this.probe.signIn({ clientId, clientSecret });
    const checked = await this.probe.check({
      site,
      baseUrl: cloud.baseUrl,
      accessToken: token.accessToken,
      notFound: 'refused',
    });

    await this.vault.hold({
      ...cloud,
      ...checked,
      workspaceId,
      site,
      clientId,
      clientSecret,
      token,
      addedBy: props.userId,
    });
    return this.view(props);
  }

  async check(
    props: JiraServiceAccountChange,
  ): Promise<JiraServiceAccountState> {
    await this.requireSite(props);
    this.throttle.attempt({ userId: props.userId });
    const account = await this.vault.find(props);
    if (account === null) {
      throw new JiraServiceAccountNotFoundError({ site: props.site });
    }

    await this.checkStored(account);
    return this.view(props);
  }

  async remove(
    props: JiraServiceAccountChange,
  ): Promise<JiraServiceAccountState> {
    if ((await this.vault.find(props)) === null) {
      await this.requireSite(props);
    }
    this.throttle.attempt({ userId: props.userId });
    if (!(await this.vault.discard(props))) {
      throw new JiraServiceAccountNotFoundError({ site: props.site });
    }
    return VaultedJiraServiceAccounts.shown(null);
  }

  /** Records what Atlassian says of the account, unless it was replaced or removed meanwhile. */
  private async checkStored(account: StoredJiraServiceAccount): Promise<void> {
    const key = { workspaceId: account.workspaceId, id: account.id };
    const clientSecret = this.vault.secret(account);
    try {
      const { token, checked } = await this.probe.verify({
        clientId: account.clientId,
        clientSecret,
        site: account.site,
        cloudId: account.cloudId,
        baseUrl: account.baseUrl,
      });
      await this.vault.keepLogin({ ...key, token, checked });
    } catch (error) {
      if (!(error instanceof JiraServiceAccountRefusedError)) {
        throw error;
      }
      await this.vault.markBroken({ ...key, reason: error.reason });
    }
  }

  private async requireSite(props: {
    workspaceId: string;
    site: string;
  }): Promise<void> {
    const sites = await this.sites.list({ workspaceId: props.workspaceId });
    if (!sites.some(({ site }) => site === props.site)) {
      throw new JiraServiceAccountSiteNotFoundError({ site: props.site });
    }
  }

  /** An account as the web may see it. */
  static shown(
    account: StoredJiraServiceAccount | null,
  ): JiraServiceAccountState {
    if (account === null) {
      return { account: null };
    }
    const { broken } = account;
    return {
      account: {
        clientId: account.clientId,
        accountName: account.accountName,
        missingPermissions: account.missingPermissions,
        checkedAt: account.checkedAt.toISOString(),
        addedAt: account.createdAt.toISOString(),
        broken:
          broken === null
            ? null
            : { since: broken.since.toISOString(), reason: broken.reason },
      },
    };
  }
}
