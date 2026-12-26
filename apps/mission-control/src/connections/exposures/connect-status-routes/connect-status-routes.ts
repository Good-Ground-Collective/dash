import type { ConnectFlow } from '@dash/integrations-core';

import {
  connectQuerySchema,
  connectStatusSchema,
} from '#src/connections/contracts/connections.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import type { ConnectState } from '#src/connections/services/connect-state/connect-state.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

/**
 * `GET /integrations/<provider>/connect`: the install and authorize URLs for the web's “Connect”
 * button, the linked account and the active workspace's owned connections. Every member reads
 * it; the callbacks refuse to record a connection without `connections:manage`. The URLs' state
 * names the workspace the flow was started in.
 */
export class ConnectStatusRoutes {
  private readonly connections: OwnedConnections;
  private readonly flow: ConnectFlow;
  private readonly access: ConnectionAccess;
  private readonly state: ConnectState;
  private readonly paths: ConnectPaths;

  constructor(props: {
    connections: OwnedConnections;
    flow: ConnectFlow;
    access: ConnectionAccess;
    state: ConnectState;
    paths: ConnectPaths;
  }) {
    this.connections = props.connections;
    this.flow = props.flow;
    this.access = props.access;
    this.state = props.state;
    this.paths = props.paths;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      `${this.paths.prefix}/connect`,
      {
        schema: {
          querystring: connectQuerySchema,
          response: { 200: connectStatusSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.access.reader(request);
        const returnTo = request.query.returnTo ?? this.paths.defaultReturnTo;
        const base = {
          userId,
          workspaceId,
          provider: this.connections.provider,
          returnTo,
        };
        return {
          installUrl: this.flow.installUrl({ state: this.state.issue(base) }),
          authorizeUrl: this.flow.authorizeUrl({
            state: this.state.issue(base),
            redirectUrl: this.paths.callbackUrl,
          }),
          account: await this.connections.linkedAccount({ userId }),
          connections: await this.connections.list({ workspaceId }),
        };
      },
    );
  }
}
