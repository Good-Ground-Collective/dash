import { z } from 'zod';

import type { StoredJiraServiceAccount } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import { VaultedJiraServiceAccounts } from '#src/connections/services/jira-service-accounts/jira-service-accounts.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type {
  JiraAgentSite,
  JiraAgentSites,
} from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import { JiraAppStandings } from '#src/jira-agent-access/definitions/jira-app-standing/jira-app-standings.ts';
import type {
  JiraAppConnection,
  JiraAppConnectionRepository,
} from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';
import type { JiraAppSites } from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';

/** What the workspace's agents have on each of its Jira sites, and where the app is installed from. */
export interface JiraAgentSiteList {
  /** Every site the workspace has connected, or keeps an app connection or a service account for, by address. */
  list(props: { workspaceId: string }): Promise<JiraAgentSites>;
}

const storedJiraAgentSiteListPropsSchema = z.object({
  sites: z.custom<JiraSiteVault>(),
  appConnections: z.custom<JiraAppConnectionRepository>(),
  appSites: z.custom<JiraAppSites>().nullable(),
  serviceAccounts: z.custom<JiraServiceAccountVault>(),
  installUrl: z.string().nullable(),
});

export class StoredJiraAgentSiteList implements JiraAgentSiteList {
  private readonly props: z.output<typeof storedJiraAgentSiteListPropsSchema>;

  constructor(props: z.input<typeof storedJiraAgentSiteListPropsSchema>) {
    this.props = storedJiraAgentSiteListPropsSchema.parse(props);
  }

  async list(props: { workspaceId: string }): Promise<JiraAgentSites> {
    const [held, connections, accounts] = await Promise.all([
      this.props.sites.list(props),
      this.props.appConnections.list(props),
      this.props.serviceAccounts.list(props),
    ]);
    const addresses = new Set(
      [...held, ...connections, ...accounts].map(({ site }) => site),
    );

    const sites = [...addresses].sort().map(async (site) =>
      this.shown({
        site,
        siteConnected: held.some((one) => one.site === site),
        connection: connections.find((one) => one.site === site) ?? null,
        account: accounts.find((one) => one.site === site) ?? null,
      }),
    );
    return {
      sites: await Promise.all(sites),
      installUrl: this.props.installUrl,
    };
  }

  private async shown(stored: {
    site: string;
    siteConnected: boolean;
    connection: JiraAppConnection | null;
    account: StoredJiraServiceAccount | null;
  }): Promise<JiraAgentSite> {
    const { site, siteConnected, connection, account } = stored;
    const cloudId = connection?.cloudId ?? null;
    const install =
      (await this.props.appSites?.find({ site, cloudId })) ?? null;
    const { problem } = JiraAppStandings.of(install);

    const appWorks = connection !== null && problem === null;
    const accountWorks =
      account !== null &&
      account.broken === null &&
      this.props.serviceAccounts.secretOpens(account);
    const access = StoredJiraAgentSiteList.access({
      appWorks,
      accountWorks,
      connected: connection !== null,
      added: account !== null,
    });

    return {
      site,
      siteConnected,
      access,
      working: siteConnected && (appWorks || accountWorks),
      app: {
        installed: install !== null && install.removal === null,
        connection:
          connection === null
            ? null
            : {
                connectedAt: connection.connectedAt.toISOString(),
                problem,
                missingPermissions: install?.missingPermissions ?? [],
                checkedAt: install?.checkedAt?.toISOString() ?? null,
              },
      },
      serviceAccount: VaultedJiraServiceAccounts.shown(account).account,
    };
  }

  /** The one that works, the app first, and with neither working the one that is there. */
  private static access(has: {
    appWorks: boolean;
    accountWorks: boolean;
    connected: boolean;
    added: boolean;
  }): JiraAgentSite['access'] {
    if (has.appWorks) {
      return 'app';
    }
    if (has.accountWorks) {
      return 'service-account';
    }
    if (has.connected) {
      return 'app';
    }
    return has.added ? 'service-account' : 'none';
  }
}
