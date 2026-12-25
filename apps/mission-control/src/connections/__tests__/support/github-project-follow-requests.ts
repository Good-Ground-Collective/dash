import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  adaId,
  ConnectionsHarness,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { adaInstallation } from '#src/connections/__tests__/support/projects-token-support.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export type FollowApp = Awaited<ReturnType<ConnectionsHarness['start']>>;

/** Requests to the GitHub Project follow routes as a signed-in person, Ada unless `userId` says otherwise. */
export class FollowRequests {
  /** A harness, started, where Ada made a connection for the acme organisation and one for her personal account. */
  static async started(running: ConnectionsHarness[]) {
    const harness = new ConnectionsHarness();
    running.push(harness);
    const organisation = await harness.connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: acmeInstallation,
    });
    const personal = await harness.connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: adaInstallation,
    });
    return {
      harness,
      app: await harness.start(),
      organisationId: organisation.id,
      personalId: personal.id,
    };
  }

  static follows(connectionId: string): string {
    return `/api/connections/${connectionId}/github-project-follows`;
  }

  static available(connectionId: string, after?: string): string {
    const query = after === undefined ? '' : `?after=${after}`;
    return `/api/connections/${connectionId}/github-projects${query}`;
  }

  static follow(props: {
    app: FollowApp;
    connectionId: string;
    userId?: string;
    payload?: object;
  }) {
    return props.app.inject({
      method: 'POST',
      url: FollowRequests.follows(props.connectionId),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
      payload: props.payload ?? launchProject,
    });
  }

  static unfollow(props: {
    app: FollowApp;
    connectionId: string;
    projectId: string;
    userId?: string;
  }) {
    return props.app.inject({
      method: 'DELETE',
      url: `${FollowRequests.follows(props.connectionId)}/${props.projectId}`,
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  static list(props: {
    app: FollowApp;
    connectionId: string;
    userId?: string;
  }) {
    return props.app.inject({
      url: FollowRequests.follows(props.connectionId),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  static choices(props: {
    app: FollowApp;
    connectionId: string;
    after?: string;
    userId?: string;
  }) {
    return props.app.inject({
      url: FollowRequests.available(props.connectionId, props.after),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }
}
