import type { ConnectFlow } from '@dash/integrations-core';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { AccountsRoutes } from '#src/connections/exposures/accounts-routes/accounts-routes.ts';
import { ConnectRoutes } from '#src/connections/exposures/connect-routes/connect-routes.ts';
import { ConnectStatusRoutes } from '#src/connections/exposures/connect-status-routes/connect-status-routes.ts';
import { GithubWebhookRoutes } from '#src/connections/exposures/github-webhook-routes/github-webhook-routes.ts';
import { WebhookRoutes } from '#src/connections/exposures/webhook-routes/webhook-routes.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { InstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import type { WebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import type { ConnectState } from '#src/connections/services/connect-state/connect-state.ts';
import { ConnectableAccounts } from '#src/connections/services/connectable-accounts/connectable-accounts.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import { OrganizationLookup } from '#src/connections/services/organization-lookup/organization-lookup.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { WebhookDispatch } from '#src/connections/services/webhook-dispatch/webhook-dispatch.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

/** What the routes of every connect flow share. */
interface ConnectFlowRouteSources {
  identity: Pick<Identity, 'session'>;
  workspaces: Pick<WorkspaceRepository, 'membership'>;
  authorization: WorkspaceAuthorization;
  connections: ConnectionRepository;
  installRequests: InstallRequestRepository;
  deliveries: WebhookDeliveryRepository;
  baseUrl: string;
  webOrigin: string;
  listeners: readonly ConnectListener[];
}

type ConnectFlowRoute = Pick<WebhookRoutes, 'register'>;

/**
 * The routes of one integration's connect flow: status, install and OAuth callbacks, accounts
 * and webhooks.
 */
export class ConnectFlowRoutes {
  static offered(props: {
    module: ConnectFlowRouteSources;
    flow: ConnectFlow;
    owned: OwnedConnections;
    state: ConnectState;
    dispatch: WebhookDispatch;
    access: ConnectionAccess;
  }): ConnectFlowRoute[] {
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
      ...GithubWebhookRoutes.offered(props),
    ];
  }
}
