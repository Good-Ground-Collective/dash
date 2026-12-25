import {
  type InspectedSiteAccount,
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  type SiteCredentialInspector,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';

import type {
  JiraSite,
  JiraSiteList,
} from '#src/connections/contracts/jira-sites.ts';
import {
  JiraSiteNotFoundError,
  JiraSiteRefusedError,
  JiraSiteUnavailableError,
} from '#src/connections/errors.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type {
  HeldJiraSite,
  JiraSiteVault,
} from '#src/connections/services/jira-site-vault/jira-site-vault.ts';

/**
 * The Atlassian sites a workspace reads Jira from, each with an email and API token.
 * A site is checked with Atlassian before it is kept, and the web only ever learns its
 * address, the account's name, and the last four characters of the token. Adding and
 * removing count against the rate limit of the person doing it.
 */
export interface JiraSites {
  list(props: { workspaceId: string }): Promise<JiraSiteList>;
  /**
   * Checks the credentials with Atlassian and keeps them as a new site. Throws
   * `JiraSiteRefusedError` when the site doesn't exist, Atlassian refuses the email and
   * token, the account has no Jira access there, or the site is already added with that
   * email, and `JiraSiteUnavailableError` when Atlassian gives no usable answer.
   */
  add(props: {
    userId: string;
    workspaceId: string;
    site: string;
    email: string;
    token: string;
  }): Promise<JiraSite>;
  /** Deletes the site with its token and anything read through it, and answers the sites left. Throws `JiraSiteNotFoundError` unless the workspace has it. */
  remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<JiraSiteList>;
}

export class VaultedJiraSites implements JiraSites {
  private readonly vault: JiraSiteVault;
  private readonly inspector: SiteCredentialInspector;
  private readonly throttle: JiraSiteThrottle;

  constructor(props: {
    vault: JiraSiteVault;
    inspector: SiteCredentialInspector;
    throttle: JiraSiteThrottle;
  }) {
    this.vault = props.vault;
    this.inspector = props.inspector;
    this.throttle = props.throttle;
  }

  async list(props: { workspaceId: string }): Promise<JiraSiteList> {
    return {
      sites: (await this.vault.list(props)).map(VaultedJiraSites.shown),
    };
  }

  async add(props: {
    userId: string;
    workspaceId: string;
    site: string;
    email: string;
    token: string;
  }): Promise<JiraSite> {
    this.throttle.attempt({ userId: props.userId });
    const inspected = await this.inspect(props);

    const held = await this.vault.hold({
      userId: props.userId,
      workspaceId: props.workspaceId,
      site: inspected.site,
      email: props.email,
      token: props.token,
      accountId: inspected.accountId,
      accountName: inspected.accountName,
    });
    if (held === null) {
      throw new JiraSiteRefusedError({
        reason: 'already-connected',
        message: `${inspected.site} is already connected with ${props.email}. Remove it first to add a new token.`,
      });
    }
    return VaultedJiraSites.shown(held);
  }

  async remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<JiraSiteList> {
    this.throttle.attempt({ userId: props.userId });
    const discarded = await this.vault.discard(props);
    if (!discarded) {
      throw new JiraSiteNotFoundError({ connectionId: props.connectionId });
    }
    return this.list(props);
  }

  private async inspect(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<InspectedSiteAccount> {
    try {
      return await this.inspector.inspect({
        site: props.site,
        email: props.email,
        token: props.token,
      });
    } catch (error) {
      if (error instanceof SiteNotFoundError) {
        throw new JiraSiteRefusedError({
          reason: 'wrong-site',
          message:
            'Dash couldn’t find an Atlassian site at that address. Use the address you sign in at, such as example.atlassian.net.',
        });
      }
      if (error instanceof SiteCredentialsRejectedError) {
        throw new JiraSiteRefusedError({
          reason: 'bad-credentials',
          message:
            'Atlassian rejected that email and token. Dash needs a classic API token: tokens created with “Create API token with scopes” aren’t supported, so create one with “Create API token”. Also check that the email is the one you sign in with, that you copied all of the token, and that it hasn’t expired or been revoked.',
        });
      }
      if (error instanceof SiteAccessDeniedError) {
        throw new JiraSiteRefusedError({
          reason: 'no-jira-access',
          message:
            'That account has no Jira access on this site. Ask a site admin to give it access to Jira, or use another account.',
        });
      }
      if (error instanceof SiteUnavailableError) {
        throw new JiraSiteUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  private static shown(held: HeldJiraSite): JiraSite {
    return {
      id: held.connectionId,
      site: held.site,
      accountName: held.accountName,
      token: { set: true, lastFour: held.lastFour },
      checkedAt: held.checkedAt,
      connectedAt: held.connectedAt,
    };
  }
}
