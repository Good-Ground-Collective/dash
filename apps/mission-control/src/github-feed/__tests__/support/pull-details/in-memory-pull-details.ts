import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';

/** Finds pull requests among the rows of in-memory connections, owned first. */
export class InMemoryPullDetails implements PullDetailsRepository {
  private readonly records: InMemoryGithubRecords;

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async pullRequestFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<PullRequestTarget | null> {
    const reaching = this.records.targets
      .filter(
        (target) =>
          target.connectedBy === props.connectedBy &&
          !target.suspended &&
          (target.kind === 'guest' || target.installationId !== null),
      )
      .toSorted(
        (left, right) =>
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
        };
      }
    }
    return null;
  }
}
