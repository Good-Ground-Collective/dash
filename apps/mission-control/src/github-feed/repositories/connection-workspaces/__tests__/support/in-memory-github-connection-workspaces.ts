import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { GithubConnectionWorkspaces } from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';

/** The workspace of each connection in memory. The connections are the ones `records` holds. */
export class InMemoryGithubConnectionWorkspaces implements GithubConnectionWorkspaces {
  private readonly records: InMemoryGithubRecords;

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async inWorkspace(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    return this.records.targets.some(
      (target) =>
        target.connectionId === props.connectionId &&
        target.workspaceId === props.workspaceId,
    );
  }

  async holdsPullRequest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean> {
    const connections = await this.records.recordsFor(props);
    return connections.some(({ records }) =>
      records.pullRequests.some(({ nodeId }) => nodeId === props.nodeId),
    );
  }
}
