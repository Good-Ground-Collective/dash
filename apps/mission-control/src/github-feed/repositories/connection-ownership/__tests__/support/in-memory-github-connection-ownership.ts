import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { GithubConnectionOwnership } from '#src/github-feed/repositories/connection-ownership/github-connection-ownership.ts';

/** Who made each connection in memory. The connections and who made them are the ones `records` holds. */
export class InMemoryGithubConnectionOwnership implements GithubConnectionOwnership {
  private readonly records: InMemoryGithubRecords;

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async madeBy(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    return this.records.targets.some(
      (target) =>
        target.connectionId === props.connectionId &&
        target.connectedBy === props.userId,
    );
  }
}
