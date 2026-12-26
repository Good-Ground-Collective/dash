import type { ReviewPickTriggersRepository } from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-repository.ts';

export class InMemoryReviewPickTriggers implements ReviewPickTriggersRepository {
  private readonly recorded = new Set<string>();

  async recordFirst(props: {
    userId: string;
    workspaceId: string;
    nodeIds: readonly string[];
  }): Promise<string[]> {
    const fresh: string[] = [];
    for (const nodeId of new Set(props.nodeIds)) {
      const key = `${props.userId}/${props.workspaceId}/${nodeId}`;
      if (!this.recorded.has(key)) {
        this.recorded.add(key);
        fresh.push(nodeId);
      }
    }
    return fresh;
  }
}
