import type { ReviewBotRepository } from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';

/** Each connection's review bots in memory. */
export class InMemoryReviewBots implements ReviewBotRepository {
  private readonly lists = new Map<string, string[]>();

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
}
