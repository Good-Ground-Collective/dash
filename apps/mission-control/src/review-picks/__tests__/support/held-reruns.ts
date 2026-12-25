import { expect, vi } from 'vitest';

import type { ScriptedReviewPicking } from '#src/review-picks/__tests__/support/scripted-review-picking.ts';
import type { ReviewPickJudgment } from '#src/review-picks/contracts/review-pick-judgment.ts';
import type { ReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';

const settle = { timeout: 15_000, interval: 100 };

/** Reruns asked for while a first run holds the queue, so each waits until judging is released. */
export class HeldReruns {
  private readonly props: {
    picking: ScriptedReviewPicking;
    workflows: ReviewPickWorkflows;
    asker: { userId: string; workspaceId: string };
    answer: ReviewPickJudgment;
  };

  constructor(props: HeldReruns['props']) {
    this.props = props;
  }

  async holdBehindBlocker(blocker: string): Promise<void> {
    const { picking, workflows, asker, answer } = this.props;
    picking.answer(answer).answer(answer).answer(answer).holdJudging();
    await workflows.first({ ...asker, nodeIds: [blocker] });
    await vi.waitFor(() => {
      expect(picking.judgedOf(blocker)).toHaveLength(1);
    }, settle);
  }

  async ask(
    nodeId: string,
    headSha = 'abc123',
    userId = this.props.asker.userId,
  ): Promise<void> {
    const { workflows, asker } = this.props;
    await workflows.rerun({ ...asker, userId, nodeId, headSha });
  }
}
