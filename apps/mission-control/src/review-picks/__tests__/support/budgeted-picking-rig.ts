import { z } from 'zod';

import type {
  PullDiffRead,
  PullDiffReader,
} from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import { InMemoryReviewPickSets } from '#src/review-picks/__tests__/support/in-memory-review-pick-sets.ts';
import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { BudgetedReviewPicking } from '#src/review-picks/services/review-picking/review-picking.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const settings = {
  model: 'gpt-test',
  prices: {
    inputUsdPerMTok: 0.1,
    cachedInputUsdPerMTok: 0.01,
    outputUsdPerMTok: 0.5,
  },
  maxOutputTokens: 1_000,
  maxInputBytes: 120_000,
};

const budgetedPickingRigPropsSchema = z.object({
  workspaces: z
    .custom<Pick<WorkspaceRepository, 'membership'>>()
    .default(() => new DepartableMembers()),
});

class SmallPullDiffs implements PullDiffReader {
  count = 0;

  async read(): Promise<PullDiffRead> {
    this.count += 1;
    return {
      target: {
        connectionId: 'connection-1',
        kind: 'owned',
        installationId: '1',
        repository: 'acme-labs/storefront',
        number: 12,
        title: 'Tidy the cart',
        headSha: 'abc123',
      },
      diff: ReviewPickDiffs.twoFiles(),
    };
  }
}

/** The real picking over a fake OpenAI, with a monthly budget that has room for exactly one worst-case call after nothing has been spent. The fake answers one call and fails any other. */
export class BudgetedPickingRig {
  readonly openai = new FakeOpenAi().replyWithDraft({
    draft: { picks: [{ ref: 'h1', reason: 'Charges before checking stock.' }] },
  });
  readonly spend = new InMemoryReviewPickSpend();
  readonly pickSets = new InMemoryReviewPickSets();
  readonly diffs = new SmallPullDiffs();
  readonly picking: BudgetedReviewPicking;

  constructor(props: z.input<typeof budgetedPickingRigPropsSchema> = {}) {
    const { workspaces } = budgetedPickingRigPropsSchema.parse(props);
    const picker = new OpenAiReviewPicker({
      client: this.openai.client({ timeoutMs: 200 }),
      settings,
    });
    this.picking = new BudgetedReviewPicking({
      diffs: this.diffs,
      workspaces,
      pickSets: this.pickSets,
      spend: this.spend,
      picker,
      budget: new SpendReviewPickBudget({
        spend: this.spend,
        timeZones: new FixedWorkspaceTimeZones({
          fallback: 'America/New_York',
        }),
        workspaceSettings: InMemoryWorkspaceSettingsRepository.settings({
          reviewPickMonthlyBudgetMicroUsd: picker.worstCaseCostMicroUsd() + 100,
        }),
        worstCaseMicroUsd: picker.worstCaseCostMicroUsd(),
      }),
      maxInputBytes: settings.maxInputBytes,
    });
  }
}
