import {
  type ConnectFlow,
  connectFlowCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import { GithubLinkRoutes } from '#src/connections/exposures/github-link-routes/github-link-routes.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import { ConnectFlowRoutes } from '#src/connections/exposures/connect-flow-routes/connect-flow-routes.ts';
import { JiraWebhookRoutes } from '#src/connections/exposures/jira-webhook-routes/jira-webhook-routes.ts';
import {
  type SettingsRoute,
  SettingsRoutes,
} from '#src/connections/exposures/settings-routes/settings-routes.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { InstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { WebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import {
  defaultJiraSiteThrottleSettings,
  type JiraSiteThrottle,
  WindowJiraSiteThrottle,
} from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import {
  defaultGithubGuestThrottleSettings,
  type GithubGuestThrottle,
  WindowGithubGuestThrottle,
} from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import {
  type JiraServiceAccountLogins,
  RenewingJiraServiceAccountLogins,
} from '#src/connections/services/jira-service-account-logins/jira-service-account-logins.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { JiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import {
  type ConnectionAccess,
  WorkspaceConnectionAccess,
} from '#src/connections/services/connection-access/connection-access.ts';
import {
  type ConnectState,
  SignedConnectState,
} from '#src/connections/services/connect-state/connect-state.ts';
import { OwnedInstallationChanges } from '#src/connections/services/installation-changes/installation-changes.ts';
import { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { DbosSuspensionRecheck } from '#src/connections/services/suspension-recheck/suspension-recheck.ts';
import {
  defaultProjectsTokenThrottleSettings,
  type ProjectsTokenThrottle,
  WindowProjectsTokenThrottle,
} from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { DbosWebhookDispatch } from '#src/connections/services/webhook-dispatch/webhook-dispatch.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { DbosWebhookRetention } from '#src/connections/services/webhook-retention/webhook-retention.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import {
  publicBaseUrlSchema,
  webOriginSchema,
} from '#src/platform/definitions/config/web-address-schemas.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const connectionsModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  connections: z.custom<ConnectionRepository>(),
  linkedAccounts: z.custom<LinkedAccountRepository>(),
  installRequests: z
    .custom<InstallRequestRepository>()
    .describe(
      'Organisations people asked to install the app on, through install links Dash made.',
    ),
  deliveries: z.custom<WebhookDeliveryRepository>(),
  webhookEvents: z
    .custom<WebhookEventRegistry>()
    .describe('Where modules register the webhook events they act on.'),
  secret: z
    .string()
    .min(32)
    .describe(
      "Mission Control's auth secret. Keys for the connect state and the provider token cipher are derived from it.",
    ),
  projectsTokenVault: z
    .custom<ProjectsTokenVault>()
    .nullable()
    .default(null)
    .describe(
      'Where personal Projects tokens are kept sealed. Null leaves the token routes off.',
    ),
  projectsTokenThrottle: z
    .custom<ProjectsTokenThrottle>()
    .default(
      () =>
        new WindowProjectsTokenThrottle(defaultProjectsTokenThrottleSettings),
    )
    .describe('Limits how often one person may save or remove a token.'),
  githubGuestVault: z
    .custom<GithubGuestVault>()
    .nullable()
    .default(null)
    .describe(
      'Where GitHub guest tokens are kept sealed. Null leaves the guest routes off.',
    ),
  githubGuestThrottle: z
    .custom<GithubGuestThrottle>()
    .default(
      () => new WindowGithubGuestThrottle(defaultGithubGuestThrottleSettings),
    )
    .describe(
      'Limits how often one person may add or remove GitHub guest connections.',
    ),
  jiraSiteVault: z
    .custom<JiraSiteVault>()
    .nullable()
    .default(null)
    .describe(
      'Where Jira API tokens are kept sealed. Null leaves the Jira site routes off.',
    ),
  jiraWebhookVault: z
    .custom<JiraWebhookVault>()
    .nullable()
    .default(null)
    .describe(
      'Where Jira webhook secrets are kept sealed. Null leaves the Jira webhook receiver and routes off.',
    ),
  jiraServiceAccountVault: z
    .custom<JiraServiceAccountVault>()
    .nullable()
    .default(null)
    .describe(
      'Where Jira service accounts are kept sealed. Null leaves the service account routes and logins off.',
    ),
  jiraSiteThrottle: z
    .custom<JiraSiteThrottle>()
    .default(() => new WindowJiraSiteThrottle(defaultJiraSiteThrottleSettings))
    .describe(
      'Limits how often one person may add or remove Jira sites, or change their webhooks.',
    ),
  jiraFollowing: z
    .custom<JiraFollowing>()
    .nullable()
    .default(null)
    .describe(
      'Where the ideas and epics followed on each Jira site are kept, and who is told when they change. Null leaves the follow routes off.',
    ),
  githubProjectFollowing: z
    .custom<GithubProjectFollowing>()
    .nullable()
    .default(null)
    .describe(
      'Where the GitHub Projects followed on each connection are kept, and who is told when they change. Null leaves the Project follow routes off.',
    ),
  unlinkedRuns: z
    .custom<() => UnlinkedAccountRuns>()
    .describe(
      'What stops the runs of a person who unlinks their GitHub account. Asked for on use, because tasks are wired after this module.',
    ),
  baseUrl: publicBaseUrlSchema,
  webOrigin: webOriginSchema,
  listeners: z
    .array(z.custom<ConnectListener>())
    .readonly()
    .default([])
    .describe(
      'Told when a connection becomes readable, each on its own: one failing never stops the rest.',
    ),
});

type ConnectionsModuleProps = z.output<typeof connectionsModulePropsSchema>;

type ProviderRoutes = Pick<SettingsRoute, 'register'>;

/**
 * `owned` connections: for every registered integration that offers a connect flow, the install and
 * OAuth callbacks, the connectable accounts, organisation lookups and pending install requests, and
 * the webhook endpoint under `/integrations/<provider>`, the workflows that process and prune
 * stored deliveries, and the one that lifts a suspension the provider no longer reports, and, when
 * a vault is given, the routes for the personal Projects token of a personal-account connection.
 * When a GitHub guest vault is given and a provider checks guest tokens, the routes for a
 * workspace's guest connections, which are `guest` connections of their own. When a Jira webhook
 * vault is given, the receiver for the webhooks of a workspace's Jira sites, and, with a Jira vault
 * and a provider that administers site webhooks, the routes to register and rotate them. When a
 * Jira vault is given and a provider checks site credentials, the routes for a workspace's Jira
 * sites, and, with a service account vault and a provider that signs service accounts in, the
 * routes for each site's service account and their logins. When Project follows are given and a
 * provider lists an account's Projects, the routes to choose which of a connection's Projects Dash
 * reads.
 * With GitHub's connect flow, the routes to unlink a person's account and read the App's webhook.
 * Otherwise provider-neutral: it reaches providers only through `connectFlowCapability` and `projectsTokenCapability`.
 */
export class ConnectionsModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Each provider's owned connections, by provider id. */
  readonly owned: ReadonlyMap<string, OwnedConnections>;
  /** The sites with their sealed API tokens, for any workspace. Null without the Jira token secret. */
  readonly jiraSiteVault: JiraSiteVault | null;
  /** The kept Jira service accounts. Null when they are off. */
  readonly jiraServiceAccountVault: JiraServiceAccountVault | null;
  /** Fresh logins of the Jira service accounts. Null when they are off. */
  readonly jiraServiceAccountLogins: JiraServiceAccountLogins | null;
  private readonly workflows: readonly WorkflowModule[];

  constructor(input: z.input<typeof connectionsModulePropsSchema>) {
    const props = connectionsModulePropsSchema.parse(input);
    const cipher = new AesGcmTokenCipher({ secret: props.secret });
    const state: ConnectState = new SignedConnectState({
      secret: props.secret,
    });
    const offered = props.registry.offering(connectFlowCapability);
    const flows = new Map(
      offered.map(({ integration, implementation }) => [
        integration.provider,
        implementation,
      ]),
    );
    const dispatch = new DbosWebhookDispatch({
      registry: props.webhookEvents,
      deliveries: props.deliveries,
      changes: new OwnedInstallationChanges({
        flows,
        connections: props.connections,
      }),
    });
    this.workflows = [
      dispatch,
      ...ConnectionsModule.scheduledWorkflows({ module: props, flows }),
    ];

    const access: ConnectionAccess = new WorkspaceConnectionAccess(props);
    const { owned, routes } = ConnectionsModule.providerRoutes({
      module: props,
      offered,
      cipher,
      state,
      dispatch,
      access,
    });

    routes.push(
      ...SettingsRoutes.offered({ ...props, access }),
      ...JiraWebhookRoutes.offered({ ...props, dispatch }),
    );

    this.owned = owned;
    this.jiraSiteVault = props.jiraSiteVault;
    this.jiraServiceAccountVault = props.jiraServiceAccountVault;
    this.jiraServiceAccountLogins = RenewingJiraServiceAccountLogins.offered({
      registry: props.registry,
      vault: props.jiraServiceAccountVault,
    });
    this.plugin = async (app) => {
      routes.forEach((route) => route.register(app));
    };
  }

  registerWorkflows(): void {
    for (const workflows of this.workflows) {
      workflows.registerWorkflows();
    }
  }

  async activate(): Promise<void> {
    for (const workflows of this.workflows) {
      await workflows.activate();
    }
  }

  private static scheduledWorkflows(props: {
    module: ConnectionsModuleProps;
    flows: ReadonlyMap<string, ConnectFlow>;
  }): WorkflowModule[] {
    return [
      new DbosWebhookRetention({ deliveries: props.module.deliveries }),
      new DbosSuspensionRecheck({
        flows: props.flows,
        connections: props.module.connections,
        listeners: props.module.listeners,
      }),
    ];
  }

  /** Each offered provider's connections, and the routes that link and read them. */
  private static providerRoutes(props: {
    module: ConnectionsModuleProps;
    offered: readonly {
      integration: { provider: string };
      implementation: ConnectFlow;
    }[];
    cipher: AesGcmTokenCipher;
    state: ConnectState;
    dispatch: DbosWebhookDispatch;
    access: ConnectionAccess;
  }) {
    const { module, cipher, state, dispatch, access } = props;
    const owned = new Map<string, OwnedConnections>();
    const routes: ProviderRoutes[] = [];
    for (const { integration, implementation: flow } of props.offered) {
      const connections = new OwnedConnections({
        provider: integration.provider,
        flow,
        connections: module.connections,
        linkedAccounts: module.linkedAccounts,
        cipher,
      });
      owned.set(integration.provider, connections);
      routes.push(
        ...GithubLinkRoutes.offered({
          owned: connections,
          runs: module.unlinkedRuns,
          access,
        }),
        ...ConnectFlowRoutes.offered({
          module,
          flow,
          owned: connections,
          state,
          dispatch,
          access,
        }),
      );
    }
    return { owned, routes };
  }
}
