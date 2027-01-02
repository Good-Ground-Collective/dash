import {
  type ServiceAccountSignIn,
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  type SitePermissionReader,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type {
  HeldJiraSite,
  JiraSiteVault,
} from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import {
  JiraAgentSiteNotFoundError,
  JiraAppNotConnectedError,
  JiraAppNotInstalledError,
  JiraAppUnavailableError,
  JiraSiteAdminRequiredError,
} from '#src/jira-agent-access/contracts/jira-agent-access-errors.ts';
import type { JiraAppConnectionRepository } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';
import type { JiraAppSites } from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';

/** A site of a person's active workspace, and that person. */
export interface JiraAppChange {
  userId: string;
  workspaceId: string;
  site: string;
}

/** What Jira says of one person's connection to a site. */
type AdminStanding = 'admin' | 'not-admin' | 'refused' | 'unanswered';

/** A workspace's connections to the Dash app. The changes count against the person's rate limit. */
export interface JiraAppConnecting {
  /**
   * Connects the app on the site once one of the person's own Jira connections for it
   * administers the site, then checks the app's login once. A check that fails leaves the
   * connection. Connecting again refreshes who, when and the cloud id. Throws
   * `JiraAgentSiteNotFoundError`, `JiraSiteAdminRequiredError`, `JiraAppNotInstalledError`,
   * and `JiraAppUnavailableError` when Atlassian gives no usable answer.
   */
  connect(change: JiraAppChange): Promise<void>;
  /** Removes the workspace's connection and nothing else. Throws `JiraAppNotConnectedError` when there is none. */
  disconnect(change: JiraAppChange): Promise<void>;
}

const adminCheckedJiraAppConnectingPropsSchema = z.object({
  sites: z.custom<JiraSiteVault>(),
  appConnections: z.custom<JiraAppConnectionRepository>(),
  appSites: z.custom<JiraAppSites>().nullable(),
  signIn: z.custom<Pick<ServiceAccountSignIn, 'locate'>>(),
  permissions: z.custom<Pick<SitePermissionReader, 'administers'>>(),
  throttle: z.custom<JiraSiteThrottle>(),
});

export class AdminCheckedJiraAppConnecting implements JiraAppConnecting {
  private readonly props: z.output<
    typeof adminCheckedJiraAppConnectingPropsSchema
  >;

  constructor(props: z.input<typeof adminCheckedJiraAppConnectingPropsSchema>) {
    this.props = adminCheckedJiraAppConnectingPropsSchema.parse(props);
  }

  async connect(change: JiraAppChange): Promise<void> {
    const { userId, workspaceId, site } = change;
    const held = await this.props.sites.list({ workspaceId });
    const onSite = held.filter((one) => one.site === site);
    if (onSite.length === 0) {
      throw new JiraAgentSiteNotFoundError({ site });
    }
    this.props.throttle.attempt({ userId });

    const own = onSite.filter((one) => one.connectedBy === userId);
    if (own.length === 0) {
      throw new JiraSiteAdminRequiredError({ reason: 'no-connection' });
    }
    const cloudId = await this.cloudId(site);
    await this.requireAdmin(own);

    const { appSites } = this.props;
    const install = await appSites?.find({ site, cloudId });
    if (!appSites || !install || install.removal !== null) {
      throw new JiraAppNotInstalledError({ site });
    }
    await this.props.appConnections.save({
      workspaceId,
      site,
      cloudId,
      connectedBy: userId,
      connectedAt: new Date(),
    });
    await appSites.check(install.installationId);
  }

  async disconnect(change: JiraAppChange): Promise<void> {
    this.props.throttle.attempt({ userId: change.userId });
    if (!(await this.props.appConnections.remove(change))) {
      throw new JiraAppNotConnectedError({ site: change.site });
    }
  }

  private async cloudId(site: string): Promise<string> {
    try {
      return (await this.props.signIn.locate({ site })).cloudId;
    } catch (error) {
      if (error instanceof SiteUnavailableError) {
        throw new JiraAppUnavailableError();
      }
      throw error;
    }
  }

  /** An unanswered login could be the admin's, so it outweighs one that is not. */
  private async requireAdmin(own: readonly HeldJiraSite[]): Promise<void> {
    const standings = await Promise.all(
      own.map(async (held) => this.standing(held)),
    );
    if (standings.includes('admin')) {
      return;
    }
    if (standings.includes('unanswered')) {
      throw new JiraAppUnavailableError();
    }
    throw new JiraSiteAdminRequiredError({
      reason: standings.includes('not-admin') ? 'not-admin' : 'login-refused',
    });
  }

  private async standing(held: HeldJiraSite): Promise<AdminStanding> {
    const login = await this.props.sites.open(held);
    if (login === null) {
      return 'refused';
    }
    try {
      const administers = await this.props.permissions.administers(login);
      return administers ? 'admin' : 'not-admin';
    } catch (error) {
      if (
        error instanceof SiteCredentialsRejectedError ||
        error instanceof SiteAccessDeniedError
      ) {
        return 'refused';
      }
      if (error instanceof SiteUnavailableError) {
        return 'unanswered';
      }
      throw error;
    }
  }
}
