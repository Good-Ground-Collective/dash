import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { ReviewPickSettings } from '#src/platform/definitions/config/review-pick-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  DrizzleReviewPickSpendRepository,
  type ReviewPickSpendRepository,
} from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-repository.ts';
import {
  type ReviewPickBudget,
  SpendReviewPickBudget,
} from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { DbosReviewPickSpendRetention } from '#src/review-picks/services/review-pick-spend-retention/review-pick-spend-retention.ts';
import {
  DrizzleOwnerTimeZoneReader,
  type OwnerTimeZoneReader,
} from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { OpenAiCost } from '#src/spend/services/open-ai-cost/open-ai-cost.ts';

const reviewPicksModulePropsSchema = z.object({
  spend: z.custom<ReviewPickSpendRepository>(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  budget: z
    .custom<ReviewPickBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
});

/**
 * Read these lines: the pull request lines worth a person's attention, picked by a model
 * under a monthly budget of its own. The budget stands in `budget`, and the spend behind it is
 * pruned daily.
 */
export class ReviewPicksModule implements WorkflowModule {
  readonly budget: ReviewPickBudget | null;
  readonly spend: ReviewPickSpendRepository;
  private readonly retention: DbosReviewPickSpendRetention;

  constructor(input: z.input<typeof reviewPicksModulePropsSchema>) {
    const props = reviewPicksModulePropsSchema.parse(input);
    this.budget = props.budget;
    this.spend = props.spend;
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
   * Wires the module from what the composition root already holds, with the budget metered
   * against `interimWorstCaseMicroUsd`.
   */
  static on(props: {
    database: Database;
    settings: ReviewPickSettings | null;
  }): ReviewPicksModule {
    const { database, settings } = props;
    const spend = new DrizzleReviewPickSpendRepository({ database });
    const ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });

    return new ReviewPicksModule({
      spend,
      ownerTimeZone,
      budget:
        settings === null
          ? null
          : new SpendReviewPickBudget({
              spend,
              ownerTimeZone,
              settings,
              worstCaseMicroUsd:
                ReviewPicksModule.interimWorstCaseMicroUsd(settings),
            }),
    });
  }

  /**
   * The most one call can cost, bounded without counting the prompt's tokens: the diff cap
   * read as one input token per byte, billed at the uncached input price, plus the output
   * ceiling. Interim until the real input count is known before a call.
   */
  static interimWorstCaseMicroUsd(
    settings: Pick<
      ReviewPickSettings,
      'maxInputBytes' | 'maxOutputTokens' | 'prices'
    >,
  ): number {
    return OpenAiCost.ceiling({
      inputTokens: settings.maxInputBytes,
      maxOutputTokens: settings.maxOutputTokens,
      prices: settings.prices,
    });
  }
}
