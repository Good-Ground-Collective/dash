import type {
  NewReviewPickSpend,
  ReviewPickSpendRepository,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';

export class InMemoryReviewPickSpend implements ReviewPickSpendRepository {
  recorded: NewReviewPickSpend[] = [];

  async record(spend: NewReviewPickSpend): Promise<void> {
    const duplicate = this.recorded.some(
      (stored) =>
        stored.pullRequestNodeId === spend.pullRequestNodeId &&
        stored.headSha === spend.headSha &&
        stored.spentAt.getTime() === spend.spentAt.getTime(),
    );
    if (!duplicate) {
      this.recorded.push(spend);
    }
  }

  async spentSince(props: { since: Date }): Promise<number> {
    return this.recorded
      .filter(({ spentAt }) => spentAt >= props.since)
      .reduce((total, { costMicroUsd }) => total + costMicroUsd, 0);
  }

  async deleteSpentBefore(props: { cutoff: Date }): Promise<number> {
    const before = this.recorded.length;
    this.recorded = this.recorded.filter(
      ({ spentAt }) => spentAt >= props.cutoff,
    );
    return before - this.recorded.length;
  }
}
