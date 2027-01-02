import {
  type IntegrationRegistry,
  serviceAccountSignInCapability,
  sitePermissionsCapability,
} from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectionsModule } from '#src/connections/module.ts';
import {
  type ConnectionAccess,
  WorkspaceConnectionAccess,
} from '#src/connections/services/connection-access/connection-access.ts';
import type { JiraServiceAccountLogins } from '#src/connections/services/jira-service-account-logins/jira-service-account-logins.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import {
  defaultJiraSiteThrottleSettings,
  WindowJiraSiteThrottle,
} from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { IntegrationsModule } from '#src/integrations/module.ts';
import { JiraAgentAccessRoutes } from '#src/jira-agent-access/exposures/jira-agent-access-routes/jira-agent-access-routes.ts';
import {
  DrizzleJiraAppConnectionRepository,
  type JiraAppConnectionRepository,
} from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';
import {
  type JiraAgentAccess,
  PreferredJiraAgentAccess,
} from '#src/jira-agent-access/services/jira-agent-access/jira-agent-access.ts';
import { StoredJiraAgentSiteList } from '#src/jira-agent-access/services/jira-agent-site-list/jira-agent-site-list.ts';
import { AdminCheckedJiraAppConnecting } from '#src/jira-agent-access/services/jira-app-connecting/jira-app-connecting.ts';
import type { JiraAppModule } from '#src/jira-app/module.ts';
import type { JiraAppSites } from '#src/jira-app/services/jira-app-sites/jira-app-sites.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const jiraAgentAccessModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  sites: z.custom<JiraSiteVault>().nullable(),
  serviceAccounts: z.custom<JiraServiceAccountVault>().nullable(),
  serviceAccountLogins: z.custom<JiraServiceAccountLogins>().nullable(),
  appConnections: z.custom<JiraAppConnectionRepository>(),
  appSites: z
    .custom<JiraAppSites>()
    .nullable()
    .describe('Null leaves every site without an install.'),
  installUrl: z
    .string()
    .nullable()
    .describe('Where the app is installed from, as the list answers it.'),
});

type JiraAgentAccessModuleProps = z.output<
  typeof jiraAgentAccessModulePropsSchema
>;

/**
 * The Jira logins of a workspace's agents: which sites have the Dash app or a service account,
 * connecting and disconnecting the app, and the one place to ask for a login. It is off,
 * with no route, without the Jira token secret.
 */
export class JiraAgentAccessModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Null when the module is off. */
  readonly access: JiraAgentAccess | null;

  constructor(input: z.input<typeof jiraAgentAccessModulePropsSchema>) {
    const props = jiraAgentAccessModulePropsSchema.parse(input);
    const served = JiraAgentAccessModule.served(props);

    this.access = served?.access ?? null;
    this.plugin = async (app) => {
      served?.routes.register(app);
    };
  }

  /** The module over the database, the connections and the Dash app. */
  static on(props: {
    database: Database;
    integrations: Pick<IntegrationsModule, 'registry'>;
    connections: Pick<
      ConnectionsModule,
      'jiraSiteVault' | 'jiraServiceAccountVault' | 'jiraServiceAccountLogins'
    >;
    jiraApp: Pick<JiraAppModule, 'sites' | 'installUrl'>;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    authorization: WorkspaceAuthorization;
  }): JiraAgentAccessModule {
    const { database, integrations, connections, jiraApp } = props;
    return new JiraAgentAccessModule({
      registry: integrations.registry,
      identity: props.identity,
      workspaces: props.workspaces,
      authorization: props.authorization,
      sites: connections.jiraSiteVault,
      serviceAccounts: connections.jiraServiceAccountVault,
      serviceAccountLogins: connections.jiraServiceAccountLogins,
      appConnections: new DrizzleJiraAppConnectionRepository({ database }),
      appSites: jiraApp.sites,
      installUrl: jiraApp.installUrl,
    });
  }

  private static served(props: JiraAgentAccessModuleProps) {
    const { sites, serviceAccounts, serviceAccountLogins } = props;
    const jira = props.registry
      .offering(serviceAccountSignInCapability)
      .find(({ integration }) => integration.provider === 'jira');
    const permissions = jira?.integration.capability(sitePermissionsCapability);
    if (
      sites === null ||
      serviceAccounts === null ||
      serviceAccountLogins === null ||
      jira === undefined ||
      permissions === undefined
    ) {
      return null;
    }

    const { appConnections, appSites } = props;
    const access: ConnectionAccess = new WorkspaceConnectionAccess(props);
    return {
      access: new PreferredJiraAgentAccess({
        sites,
        appConnections,
        appSites,
        serviceAccountLogins,
      }),
      routes: new JiraAgentAccessRoutes({
        sites: new StoredJiraAgentSiteList({
          sites,
          appConnections,
          appSites,
          serviceAccounts,
          installUrl: props.installUrl,
        }),
        apps: new AdminCheckedJiraAppConnecting({
          sites,
          appConnections,
          appSites,
          signIn: jira.implementation,
          permissions,
          throttle: new WindowJiraSiteThrottle(defaultJiraSiteThrottleSettings),
        }),
        access,
      }),
    };
  }
}
