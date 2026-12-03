import type { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import type { ReviewBotRepository } from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';

/** Each connection's review bots in memory. The connections and who made them are the ones `records` holds. */
export class InMemoryReviewBots implements ReviewBotRepository {
  private readonly records: InMemoryGithubRecords;
  private readonly lists = new Map<string, string[]>();

  constructor(props: { records: InMemoryGithubRecords }) {
    this.records = props.records;
  }

  async listsFor(props: {
    connectionIds: readonly string[];
  }): Promise<Map<string, string[]>> {
    return new Map(
      props.connectionIds.flatMap((id) => {
        const logins = this.lists.get(id);
        return logins === undefined ? [] : [[id, [...logins]] as const];
      }),
    );
  }

  async replace(props: {
    connectionId: string;
    logins: string[];
  }): Promise<void> {
    this.lists.set(props.connectionId, [...props.logins]);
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
