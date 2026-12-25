import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { ReviewTarget } from '#src/github-feed/contracts/pull-reviews/review-target.ts';
import type {
  PullDetailsRepository,
  ReviewTargetRepository,
} from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';

/** Finds pull requests among the rows of a workspace's in-memory connections, the person's own first and then owned before guest. */
export class InMemoryPullDetails
  implements PullDetailsRepository, ReviewTargetRepository
{
  private readonly records: InMemoryGithubRecords;

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async pullRequestFor(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null> {
    const found = this.find(props);
    if (found === null) {
      return null;
    }
    const {
      connectionId,
      kind,
      installationId,
      repository,
      number,
      title,
      headSha,
    } = found;
    return {
      connectionId,
      kind,
      installationId,
      repository,
      number,
      title,
      headSha,
    };
  }

  async reviewTargetFor(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<ReviewTarget | null> {
    return this.find(props);
  }

  private find(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): ReviewTarget | null {
    const own = (connectedBy: string | null) =>
      Number(connectedBy === props.userId);
    const reaching = this.records.targets
      .filter(
        (target) =>
          target.workspaceId === props.workspaceId &&
          !target.suspended &&
          (target.kind === 'guest' || target.installationId !== null),
      )
      .toSorted(
        (left, right) =>
          own(right.connectedBy) - own(left.connectedBy) ||
          Number(right.kind === 'owned') - Number(left.kind === 'owned'),
      );

    for (const target of reaching) {
      const stored = this.records.syncs.get(target.connectionId)?.records;
      const pullRequest = stored?.pullRequests.find(
        ({ nodeId }) => nodeId === props.nodeId,
      );
      const repository = stored?.repositories.find(
        ({ nodeId }) => nodeId === pullRequest?.repositoryNodeId,
      );
      if (pullRequest !== undefined && repository !== undefined) {
        return {
          connectionId: target.connectionId,
          kind: target.kind,
          installationId: target.installationId,
          repository: repository.fullName,
          number: pullRequest.number,
          title: pullRequest.title,
          nodeId: pullRequest.nodeId,
          connectedBy: target.connectedBy,
          headSha: pullRequest.headSha,
          author: pullRequest.author,
          state: pullRequest.state,
        };
      }
    }
    return null;
  }
}
