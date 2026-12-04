import { z } from 'zod';

import type { PullDiffReader } from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { ReviewPickSettings } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  DrizzleReviewPickSetsRepository,
  type ReviewPickSetsRepository,
} from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-repository.ts';
import {
  DrizzleReviewPickSpendRepository,
  type ReviewPickSpendRepository,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import {
  type ReviewPickBudget,
  SpendReviewPickBudget,
} from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import {
  BudgetedReviewPicking,
  type ReviewPicking,
} from '#src/review-picks/services/review-picking/review-picking.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import { DbosReviewPickSpendRetention } from '#src/review-picks/services/review-pick-spend-retention/review-pick-spend-retention.ts';
import {
  DrizzleOwnerTimeZoneReader,
  type OwnerTimeZoneReader,
} from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';

const reviewPicksModulePropsSchema = z.object({
  spend: z.custom<ReviewPickSpendRepository>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  pickSets: z.custom<ReviewPickSetsRepository>(),
  budget: z
    .custom<ReviewPickBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
  picking: z
    .custom<ReviewPicking>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing can be picked.'),
});

/**
 * Read these lines: the pull request lines worth a person's attention, picked by a model
 * under a monthly budget of its own. `picking` judges and settles one pull request, the budget
 * stands in `budget`, and the spend behind it is pruned daily.
 */
export class ReviewPicksModule implements WorkflowModule {
  readonly budget: ReviewPickBudget | null;
  readonly spend: ReviewPickSpendRepository;
  readonly pickSets: ReviewPickSetsRepository;
  readonly picking: ReviewPicking | null;
  private readonly retention: DbosReviewPickSpendRetention;

  constructor(input: z.input<typeof reviewPicksModulePropsSchema>) {
    const props = reviewPicksModulePropsSchema.parse(input);
    this.budget = props.budget;
    this.spend = props.spend;
    this.pickSets = props.pickSets;
    this.picking = props.picking;
    this.retention = new DbosReviewPickSpendRetention({
      spend: props.spend,
      ownerTimeZone: props.ownerTimeZone,
    });
  }

  async activate(): Promise<void> {
    await this.retention.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
  }

  /**
   * Wires the module from what the composition root already holds. Without settings there is
   * no picker, budget or picking. The budget meters each call at the picker's worst case.
   */
  static on(props: {
    database: Database;
    config: { reviewPicks: ReviewPickSettings | null };
    diffs: PullDiffReader;
  }): ReviewPicksModule {
    const { database, diffs } = props;
    const settings = props.config.reviewPicks;
    const spend = new DrizzleReviewPickSpendRepository({ database });
    const pickSets = new DrizzleReviewPickSetsRepository({ database });
    const ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });
    if (settings === null) {
      return new ReviewPicksModule({
        spend,
        pickSets,
        ownerTimeZone,
        budget: null,
        picking: null,
      });
    }

    const picker = OpenAiReviewPicker.fromSettings(settings);
    const budget = new SpendReviewPickBudget({
      spend,
      ownerTimeZone,
      settings,
      worstCaseMicroUsd: picker.worstCaseCostMicroUsd(),
    });
    return new ReviewPicksModule({
      spend,
      pickSets,
      ownerTimeZone,
      budget,
      picking: new BudgetedReviewPicking({
        diffs,
        pickSets,
        spend,
        picker,
        budget,
        maxInputBytes: settings.maxInputBytes,
      }),
    });
  }
}
