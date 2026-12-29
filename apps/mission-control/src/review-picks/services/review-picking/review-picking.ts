import { z } from 'zod';

import type { PullDiffReader } from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import type { ReviewPickJudgment } from '#src/review-picks/contracts/review-pick-judgment.ts';
import type { ReviewPickSet } from '#src/review-picks/contracts/review-pick-set.ts';
import {
  ReviewPickFailedError,
  ReviewPickRequesterLeftError,
} from '#src/review-picks/errors.ts';
import type { ReviewPickSetsRepository } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';
import type { ReviewPickSpendRepository } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import type { ReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { ReviewPickInput } from '#src/review-picks/services/review-pick-input/review-pick-input.ts';
import { ReviewPickValidation } from '#src/review-picks/services/review-pick-validation/review-pick-validation.ts';
import type { ReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const budgetedReviewPickingPropsSchema = z.object({
  diffs: z.custom<PullDiffReader>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  pickSets: z.custom<Pick<ReviewPickSetsRepository, 'store'>>(),
  spend: z.custom<Pick<ReviewPickSpendRepository, 'record'>>(),
  picker: z
    .custom<ReviewPicker>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing can be picked.'),
  budget: z
    .custom<ReviewPickBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
  maxInputBytes: z
    .int()
    .positive()
    .describe('The most bytes of a diff read for the model.'),
});

export interface ReviewPicking {
  /** Reads the pull request's diff and asks the model for the hunks worth reading, while there is a key and budget left, and stores nothing. A model call that fails is an answer, not an error. Reading the diff can still reject, as `PullDiffReader` does, and rejects with `ReviewPickRequesterLeftError`, reading nothing, when the person is no longer in the workspace. */
  judge(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    now: Date;
  }): Promise<ReviewPickJudgment>;
  /** Meters the call and stores the judgment as the workspace's pick set for the pull request. A judgment that made no call because picking is off or the budget is used leaves the stored set as it was. */
  settle(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    judgment: ReviewPickJudgment;
    now: Date;
  }): Promise<void>;
}

/** Picks the lines of a pull request worth reading within the month's budget, in two steps so a durable workflow can keep what judging found before it is settled. */
export class BudgetedReviewPicking implements ReviewPicking {
  private readonly diffs: PullDiffReader;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private readonly pickSets: Pick<ReviewPickSetsRepository, 'store'>;
  private readonly spend: Pick<ReviewPickSpendRepository, 'record'>;
  private readonly picker: ReviewPicker | null;
  private readonly budget: ReviewPickBudget | null;
  private readonly maxInputBytes: number;

  constructor(props: z.input<typeof budgetedReviewPickingPropsSchema>) {
    const parsed = budgetedReviewPickingPropsSchema.parse(props);
    this.diffs = parsed.diffs;
    this.workspaces = parsed.workspaces;
    this.pickSets = parsed.pickSets;
    this.spend = parsed.spend;
    this.picker = parsed.picker;
    this.budget = parsed.budget;
    this.maxInputBytes = parsed.maxInputBytes;
  }

  async judge(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    now: Date;
  }): Promise<ReviewPickJudgment> {
    const { picker, budget, maxInputBytes: maxBytes } = this;
    if (picker === null || budget === null) {
      return { status: 'not_configured' };
    }
    const standing = await budget.standing({ now: props.now });
    if (standing.reached) {
      return { status: 'budget_reached' };
    }

    await this.requireMember(props);

    const { target, diff } = await this.diffs.read({
      workspaceId: props.workspaceId,
      userId: props.userId,
      nodeId: props.nodeId,
      maxBytes,
    });
    const { headSha } = diff;
    const input = ReviewPickInput.from({ pull: target, diff, maxBytes });
    const { truncated } = input;
    if (input.refs.size === 0) {
      return { status: 'empty', headSha, truncated };
    }

    try {
      const picked = await picker.pick(input.text);
      const kept = ReviewPickValidation.keep({
        answer: picked.answer,
        refs: input.refs,
      });
      return {
        status: 'picked',
        headSha,
        truncated,
        picks: kept.picks,
        dropped: kept.dropped,
        model: picked.model,
        tokens: picked.tokens,
        costMicroUsd: picked.costMicroUsd,
      };
    } catch (error) {
      if (!(error instanceof ReviewPickFailedError)) {
        throw error;
      }
      return {
        status: 'failed',
        headSha,
        truncated,
        reason: error.reason,
        model: error.model,
        tokens: error.tokens,
        costMicroUsd: error.costMicroUsd,
      };
    }
  }

  async settle(props: {
    userId: string;
    workspaceId: string;
    nodeId: string;
    judgment: ReviewPickJudgment;
    now: Date;
  }): Promise<void> {
    const { judgment, now } = props;
    if (
      judgment.status === 'not_configured' ||
      judgment.status === 'budget_reached'
    ) {
      return;
    }

    if (judgment.status !== 'empty') {
      await this.spend.record({
        workspaceId: props.workspaceId,
        userId: props.userId,
        pullRequestNodeId: props.nodeId,
        headSha: judgment.headSha,
        model: judgment.model,
        tokens: judgment.tokens,
        costMicroUsd: judgment.costMicroUsd,
        spentAt: now,
      });
    }
    await this.pickSets.store({
      workspaceId: props.workspaceId,
      set: BudgetedReviewPicking.setOf({
        nodeId: props.nodeId,
        judgment,
        now,
      }),
    });
  }

  private async requireMember(requester: {
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    if ((await this.workspaces.membership(requester)) === null) {
      throw new ReviewPickRequesterLeftError();
    }
  }

  private static setOf(props: {
    nodeId: string;
    judgment: Exclude<
      ReviewPickJudgment,
      { status: 'not_configured' | 'budget_reached' }
    >;
    now: Date;
  }): ReviewPickSet {
    const { nodeId, judgment, now } = props;
    const base = {
      nodeId,
      headSha: judgment.headSha,
      truncated: judgment.truncated,
      pickedAt: now,
    };
    if (judgment.status === 'empty') {
      return {
        ...base,
        status: 'empty',
        picks: [],
        dropped: 0,
        model: null,
        failure: null,
      };
    }
    if (judgment.status === 'failed') {
      return {
        ...base,
        status: 'failed',
        picks: [],
        dropped: 0,
        model: judgment.model,
        failure: judgment.reason,
      };
    }
    return {
      ...base,
      status: 'picked',
      picks: judgment.picks,
      dropped: judgment.dropped,
      model: judgment.model,
      failure: null,
    };
  }
}
