import { z } from 'zod';

import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { SyncRequestRepository } from '#src/github-feed/repositories/sync-requests/sync-request-repository.ts';

const githubSyncRequestsPropsSchema = z.object({
  connections:
    z.custom<Pick<ConnectionRepository, 'connectionsForInstallations'>>(),
  requests: z.custom<SyncRequestRepository>(),
});

/** Notes when GitHub reports a change to a connection, so a read already under way can tell it started too early. */
export interface GithubSyncRequests {
  /** Records the change for the installation's connection and returns its id, or null when Dash has no connection for it. */
  request(props: {
    installationId: string;
    requestedAt: Date;
  }): Promise<string | null>;
  requestedSince(props: {
    connectionId: string;
    since: Date;
  }): Promise<boolean>;
  /** Connections with a reported change that no stored read has covered, such as one a deploy interrupted. */
  connectionIdsAwaitingRead(): Promise<string[]>;
}

export class RecordedGithubSyncRequests implements GithubSyncRequests {
  private readonly connections: Pick<
    ConnectionRepository,
    'connectionsForInstallations'
  >;
  private readonly requests: SyncRequestRepository;

  constructor(props: z.input<typeof githubSyncRequestsPropsSchema>) {
    const parsed = githubSyncRequestsPropsSchema.parse(props);
    this.connections = parsed.connections;
    this.requests = parsed.requests;
  }

  async request(props: {
    installationId: string;
    requestedAt: Date;
  }): Promise<string | null> {
    const connections = await this.connections.connectionsForInstallations({
      provider: 'github',
      installationIds: [props.installationId],
    });
    const connectionId = connections.get(props.installationId)?.connectionId;
    if (connectionId === undefined) {
      return null;
    }
    await this.requests.request({
      connectionId,
      requestedAt: props.requestedAt,
    });
    return connectionId;
  }

  async requestedSince(props: {
    connectionId: string;
    since: Date;
  }): Promise<boolean> {
    return this.requests.requestedSince(props);
  }

  async connectionIdsAwaitingRead(): Promise<string[]> {
    return this.requests.connectionIdsAwaitingRead();
  }
}
