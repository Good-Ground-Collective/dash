import type { ReviewPickSet } from '#src/review-picks/contracts/review-pick-set.ts';
import type { ReviewPickSetsRepository } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';

export class InMemoryReviewPickSets implements ReviewPickSetsRepository {
  private readonly sets = new Map<string, ReviewPickSet>();

  async store(set: ReviewPickSet): Promise<void> {
    this.sets.set(set.nodeId, set);
  }

  async latest(props: { nodeId: string }): Promise<ReviewPickSet | null> {
    return this.sets.get(props.nodeId) ?? null;
  }
}
