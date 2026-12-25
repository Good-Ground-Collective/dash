import {
  type ConnectFlow,
  connectFlowCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowing } from '#src/connections/contracts/github-project-following.ts';
import type { JiraFollowing } from '#src/connections/contracts/jira-following.ts';
import { AccountsRoutes } from '#src/connections/exposures/accounts-routes/accounts-routes.ts';
import { ConnectRoutes } from '#src/connections/exposures/connect-routes/connect-routes.ts';
import { ConnectStatusRoutes } from '#src/connections/exposures/connect-status-routes/connect-status-routes.ts';
import { SettingsRoutes } from '#src/connections/exposures/settings-routes/settings-routes.ts';
import { WebhookRoutes } from '#src/connections/exposures/webhook-routes/webhook-routes.ts';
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
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import {
  type ConnectionAccess,
  WorkspaceConnectionAccess,
} from '#src/connections/services/connection-access/connection-access.ts';
import { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import { ConnectableAccounts } from '#src/connections/services/connectable-accounts/connectable-accounts.ts';
import {
  type ConnectState,
  SignedConnectState,
} from '#src/connections/services/connect-state/connect-state.ts';
import { OwnedInstallationChanges } from '#src/connections/services/installation-changes/installation-changes.ts';
import { OrganizationLookup } from '#src/connections/services/organization-lookup/organization-lookup.ts';
import { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { DbosSuspensionRecheck } from '#src/connections/services/suspension-recheck/suspension-recheck.ts';
import {
  defaultProjectsTokenThrottleSettings,
  type ProjectsTokenThrottle,
  WindowProjectsTokenThrottle,
} from '#src/connections/services/projects-token-throttle/projects-token-throttle.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import {
  DbosWebhookDispatch,
  type WebhookDispatch,
} from '#src/connections/services/webhook-dispatch/webhook-dispatch.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { DbosWebhookRetention } from '#src/connections/services/webhook-retention/webhook-retention.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import {
  publicBaseUrlSchema,
  webOriginSchema,
} from '#src/platform/definitions/config/app-config.ts';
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
  jiraSiteThrottle: z
    .custom<JiraSiteThrottle>()
    .default(() => new WindowJiraSiteThrottle(defaultJiraSiteThrottleSettings))
    .describe('Limits how often one person may add or remove Jira sites.'),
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

type ProviderRoutes = Pick<WebhookRoutes, 'register'>;

/**
 * `owned` connections: for every registered integration that offers a connect flow, the
 * install and OAuth callbacks, the connectable accounts, organisation lookups and pending
 * install requests, and the webhook endpoint under
 * `/integrations/<provider>`, the workflows that process and prune stored deliveries, and the
 * one that lifts a suspension the provider no longer reports, and, when a vault is given, the
 * routes for the personal Projects token of a personal-account connection. When a GitHub guest
 * vault is given and a provider checks guest tokens, the routes for a workspace's guest
 * connections, which are `guest` connections of their own. When a Jira vault
 * is given and a provider checks site credentials, the routes for a workspace's Jira sites. When
 * Project follows are given and a provider lists an account's Projects, the routes to choose
 * which of a connection's Projects Dash reads.
 * Provider-neutral: it reaches providers only through `connectFlowCapability` and `projectsTokenCapability`.
 */
export class ConnectionsModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Each provider's owned connections, by provider id. */
  readonly owned: ReadonlyMap<string, OwnedConnections>;
  private readonly workflows: readonly WorkflowModule[];

  constructor(input: z.input<typeof connectionsModulePropsSchema>) {
    const props = connectionsModulePropsSchema.parse(input);
    const cipher = new AesGcmTokenCipher({ secret: props.secret });
    const state: ConnectState = new SignedConnectState({
      secret: props.secret,
    });
    const owned = new Map<string, OwnedConnections>();
    const routes: ProviderRoutes[] = [];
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

    for (const { integration, implementation: flow } of offered) {
      const connections = new OwnedConnections({
        provider: integration.provider,
        flow,
        connections: props.connections,
        linkedAccounts: props.linkedAccounts,
        cipher,
      });
      owned.set(integration.provider, connections);
      routes.push(
        ...ConnectionsModule.routesFor({
          module: props,
          flow,
          owned: connections,
          state,
          dispatch,
          access,
        }),
      );
    }

    routes.push(...SettingsRoutes.offered({ ...props, access }));

    this.owned = owned;
    this.plugin = async (app) => {
      for (const route of routes) {
        route.register(app);
      }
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

  private static routesFor(props: {
    module: ConnectionsModuleProps;
    flow: ConnectFlow;
    owned: OwnedConnections;
    state: ConnectState;
    dispatch: WebhookDispatch;
    access: ConnectionAccess;
  }): ProviderRoutes[] {
    const { module, flow, owned, state, access } = props;
    const paths = new ConnectPaths({
      provider: owned.provider,
      baseUrl: module.baseUrl,
    });
    return [
      new ConnectStatusRoutes({
        connections: owned,
        flow,
        access,
        state,
        paths,
      }),
      new ConnectRoutes({
        connections: owned,
        flow,
        identity: module.identity,
        workspaces: module.workspaces,
        authorization: module.authorization,
        state,
        paths,
        webOrigin: module.webOrigin,
        listeners: module.listeners,
        requests: module.installRequests,
      }),
      new AccountsRoutes({
        accounts: new ConnectableAccounts({
          owned,
          flow,
          connections: module.connections,
          requests: module.installRequests,
        }),
        lookup: new OrganizationLookup({
          owned,
          flow,
          requests: module.installRequests,
        }),
        flow,
        access,
        state,
        paths,
      }),
      new WebhookRoutes({
        provider: owned.provider,
        flow,
        connections: module.connections,
        deliveries: module.deliveries,
        dispatch: props.dispatch,
      }),
    ];
  }
}
