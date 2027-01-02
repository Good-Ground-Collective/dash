import { z } from 'zod';

import {
  JiraServiceAccountNotFoundError,
  JiraServiceAccountRefusedError,
  JiraServiceAccountSecretUnreadableError,
  JiraServiceAccountUnavailableError,
} from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import type { JiraServiceAccountLogins } from '#src/connections/services/jira-service-account-logins/jira-service-account-logins.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { JiraAgentNoLoginReason } from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import type { JiraAgentLoginAnswer } from '#src/jira-agent-access/contracts/jira-agent-login.ts';
import { JiraAppStandings } from '#src/jira-agent-access/definitions/jira-app-standing/jira-app-standings.ts';
import type { JiraAppConnectionRepository } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';
import type { JiraAppSites } from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';

const serviceAccountRefusals = [
  [JiraServiceAccountNotFoundError, 'nothing-connected'],
  [JiraServiceAccountRefusedError, 'service-account-broken'],
  [JiraServiceAccountSecretUnreadableError, 'service-account-unreadable'],
  [JiraServiceAccountUnavailableError, 'unavailable'],
] as const satisfies readonly (readonly [
  abstract new (...props: never[]) => Error,
  JiraAgentNoLoginReason,
])[];

/** The one place to ask for an agent's Jira login. It is never a person's API token. */
export interface JiraAgentAccess {
  /**
   * The app's login when the workspace has connected the app and it can give one, otherwise
   * the service account's. With neither, the reason: `unavailable` when the service account's
   * answer was that, else the app's when the app is connected, else the service account's.
   * A site the workspace has not connected gives `site-not-connected`: neither the app nor
   * the service account is looked at, and nothing is signed in.
   */
  login(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAgentLoginAnswer>;
}

const preferredJiraAgentAccessPropsSchema = z.object({
  sites: z.custom<JiraSiteVault>(),
  appConnections: z.custom<JiraAppConnectionRepository>(),
  appSites: z.custom<JiraAppSites>().nullable(),
  serviceAccountLogins: z.custom<JiraServiceAccountLogins>(),
});

export class PreferredJiraAgentAccess implements JiraAgentAccess {
  private readonly props: z.output<typeof preferredJiraAgentAccessPropsSchema>;

  constructor(props: z.input<typeof preferredJiraAgentAccessPropsSchema>) {
    this.props = preferredJiraAgentAccessPropsSchema.parse(props);
  }

  async login(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAgentLoginAnswer> {
    const held = await this.props.sites.list(props);
    if (!held.some(({ site }) => site === props.site)) {
      return { login: null, reason: 'site-not-connected' };
    }

    const app = await this.fromApp(props);
    if (app !== null && app.login !== null) {
      return app;
    }
    const account = await this.fromServiceAccount(props);
    if (account.login !== null || account.reason === 'unavailable') {
      return account;
    }
    return app ?? account;
  }

  /** Null when the workspace has not connected the app on the site. */
  private async fromApp(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAgentLoginAnswer | null> {
    const connection = await this.props.appConnections.find(props);
    if (connection === null) {
      return null;
    }
    const { site, cloudId } = connection;
    const install =
      (await this.props.appSites?.find({ site, cloudId })) ?? null;

    const standing = JiraAppStandings.of(install);
    if (standing.problem !== null) {
      return { login: null, reason: standing.problem };
    }
    const { baseUrl } = standing;
    return {
      login: { source: 'app', site, cloudId, baseUrl, ...standing.login },
    };
  }

  private async fromServiceAccount(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAgentLoginAnswer> {
    try {
      const login = await this.props.serviceAccountLogins.login(props);
      return { login: { source: 'service-account', ...login } };
    } catch (error) {
      const refusal = serviceAccountRefusals.find(
        ([failure]) => error instanceof failure,
      );
      if (refusal === undefined) {
        throw error;
      }
      return { login: null, reason: refusal[1] };
    }
  }
}
