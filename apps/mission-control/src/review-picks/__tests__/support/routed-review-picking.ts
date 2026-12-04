import type { ReviewPickJudgment } from '#src/review-picks/contracts/review-pick-judgment.ts';
import type { ReviewPicking } from '#src/review-picks/services/review-picking/review-picking.ts';

/** Sends the pull requests whose node id starts with `prefix` to `chosen` and every other one to `otherwise`, so one registered workflow can run against two pickings. */
export class RoutedReviewPicking implements ReviewPicking {
  private readonly prefix: string;
  private readonly chosen: ReviewPicking;
  private readonly otherwise: ReviewPicking;

  constructor(props: {
    prefix: string;
    chosen: ReviewPicking;
    otherwise: ReviewPicking;
  }) {
    this.prefix = props.prefix;
    this.chosen = props.chosen;
    this.otherwise = props.otherwise;
  }

  async judge(
    props: Parameters<ReviewPicking['judge']>[0],
  ): Promise<ReviewPickJudgment> {
    return this.of(props.nodeId).judge(props);
  }

  async settle(props: Parameters<ReviewPicking['settle']>[0]): Promise<void> {
    await this.of(props.nodeId).settle(props);
  }

  private of(nodeId: string): ReviewPicking {
    return nodeId.startsWith(this.prefix) ? this.chosen : this.otherwise;
  }
}
