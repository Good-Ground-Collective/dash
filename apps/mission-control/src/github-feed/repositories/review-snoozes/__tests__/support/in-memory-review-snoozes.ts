import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';
import type { ReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';

/** Each person's snoozes in memory. */
export class InMemoryReviewSnoozes implements ReviewSnoozeRepository {
  private readonly snoozes = new Map<string, Map<string, ReviewSnooze>>();

  async activeFor(props: {
    userId: string;
    now: Date;
  }): Promise<ReviewSnooze[]> {
    const owned = this.snoozes.get(props.userId) ?? new Map();
    for (const [id, snooze] of owned) {
      if (snooze.until <= props.now) {
        owned.delete(id);
      }
    }
    return [...owned.values()];
  }

  async snooze(props: {
    userId: string;
    pullRequestId: string;
    headSha: string;
    until: Date;
    snoozedAt: Date;
  }): Promise<void> {
    const owned = this.snoozes.get(props.userId) ?? new Map();
    owned.set(props.pullRequestId, {
      pullRequestId: props.pullRequestId,
      headSha: props.headSha,
      until: props.until,
    });
    this.snoozes.set(props.userId, owned);
  }

  async forgetMoved(props: {
    userId: string;
    snoozes: readonly { pullRequestId: string; headSha: string }[];
  }): Promise<void> {
    const owned = this.snoozes.get(props.userId);
    for (const { pullRequestId, headSha } of props.snoozes) {
      if (owned?.get(pullRequestId)?.headSha === headSha) {
        owned.delete(pullRequestId);
      }
    }
  }

  async unsnooze(props: {
    userId: string;
    pullRequestId: string;
  }): Promise<boolean> {
    return this.snoozes.get(props.userId)?.delete(props.pullRequestId) ?? false;
  }
}
