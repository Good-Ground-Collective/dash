import type { ReviewPickSet } from '#src/review-picks/contracts/review-pick-set.ts';
import type { ReviewPickSetsRepository } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';

export class InMemoryReviewPickSets implements ReviewPickSetsRepository {
  private readonly sets = new Map<string, ReviewPickSet>();

  async store(props: {
    workspaceId: string;
    set: ReviewPickSet;
  }): Promise<void> {
    this.sets.set(`${props.workspaceId}/${props.set.nodeId}`, props.set);
  }

  async latest(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<ReviewPickSet | null> {
    return this.sets.get(`${props.workspaceId}/${props.nodeId}`) ?? null;
  }
}
