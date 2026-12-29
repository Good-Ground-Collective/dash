import { RecordedSpend } from '#src/spend/__tests__/support/recorded-spend.ts';
import type {
  NewReviewPickSpend,
  ReviewPickSpendRepository,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';

export class InMemoryReviewPickSpend implements ReviewPickSpendRepository {
  recorded: NewReviewPickSpend[] = [];

  async record(spend: NewReviewPickSpend): Promise<void> {
    const duplicate = this.recorded.some(
      (stored) =>
        stored.workspaceId === spend.workspaceId &&
        stored.pullRequestNodeId === spend.pullRequestNodeId &&
        stored.headSha === spend.headSha &&
        stored.spentAt.getTime() === spend.spentAt.getTime(),
    );
    if (!duplicate) {
      this.recorded.push(spend);
    }
  }

  async spentSince(props: {
    since: Date;
    workspaceId: string;
  }): Promise<number> {
    return RecordedSpend.total(
      this.recorded.filter(
        ({ workspaceId }) => workspaceId === props.workspaceId,
      ),
      props.since,
    );
  }

  async spentAcrossWorkspaces(props: { since: Date }): Promise<number> {
    return RecordedSpend.total(this.recorded, props.since);
  }

  async deleteSpentBefore(props: {
    workspaceId: string;
    cutoff: Date;
  }): Promise<number> {
    const before = this.recorded.length;
    this.recorded = this.recorded.filter(
      ({ workspaceId, spentAt }) =>
        workspaceId !== props.workspaceId || spentAt >= props.cutoff,
    );
    return before - this.recorded.length;
  }
}
