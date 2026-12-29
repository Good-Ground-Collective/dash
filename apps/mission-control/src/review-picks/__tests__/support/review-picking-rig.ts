import type { PullRequestDiff } from '@dash/integrations-core';
import { z } from 'zod';

import type {
  PullDiffRead,
  PullDiffReader,
} from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import { InMemoryReviewPickSets } from '#src/review-picks/__tests__/support/in-memory-review-pick-sets.ts';
import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import {
  BudgetedReviewPicking,
  type ReviewPicking,
} from '#src/review-picks/services/review-picking/review-picking.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import type { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const graceId = '00000000-0000-4000-8000-00000000000a';
export const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
export const nodeId = 'PR_kwDOacme1';
export const now = new Date('2026-11-26T12:00:00.000Z');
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

const fakePullDiffsPropsSchema = z.object({
  diff: z.custom<PullRequestDiff>(),
});

const rigPropsSchema = z.object({
  openai: z.custom<FakeOpenAi>(),
  diff: z.custom<PullRequestDiff>().default(() => ReviewPickDiffs.twoFiles()),
  configured: z.boolean().default(true),
  monthlyBudgetMicroUsd: z.int().default(10_000_000),
});

class FakePullDiffs implements PullDiffReader {
  readonly reads: {
    workspaceId: string;
    userId: string;
    nodeId: string;
    maxBytes: number;
  }[] = [];

  private readonly diff: PullRequestDiff;

  constructor(props: z.input<typeof fakePullDiffsPropsSchema>) {
    this.diff = fakePullDiffsPropsSchema.parse(props).diff;
  }

  async read(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
    maxBytes: number;
  }): Promise<PullDiffRead> {
    this.reads.push(props);
    return {
      target: {
        connectionId: 'connection-1',
        kind: 'owned',
        installationId: '1',
        repository: 'acme-labs/storefront',
        number: 12,
        title: 'Tidy the cart',
        headSha: 'stale000',
      },
      diff: this.diff,
    };
  }
}

/** The real picking for Grace over a fake OpenAI, in memory. */
export class ReviewPickingRig {
  readonly spend = new InMemoryReviewPickSpend();
  readonly pickSets = new InMemoryReviewPickSets();
  readonly diffs: FakePullDiffs;
  readonly members = new DepartableMembers();
  readonly picking: ReviewPicking;

  constructor(props: z.input<typeof rigPropsSchema>) {
    const parsed = rigPropsSchema.parse(props);
    this.diffs = new FakePullDiffs({ diff: parsed.diff });
    const picker = new OpenAiReviewPicker({
      client: parsed.openai.client({ timeoutMs: 200 }),
      settings,
    });
    const budget = new SpendReviewPickBudget({
      spend: this.spend,
      timeZones: new FixedWorkspaceTimeZones({ fallback: 'America/New_York' }),
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings({
        reviewPickMonthlyBudgetMicroUsd: parsed.monthlyBudgetMicroUsd,
      }),
      worstCaseMicroUsd: picker.worstCaseCostMicroUsd(),
    });
    this.picking = new BudgetedReviewPicking({
      diffs: this.diffs,
      workspaces: this.members,
      pickSets: this.pickSets,
      spend: this.spend,
      picker: parsed.configured ? picker : null,
      budget: parsed.configured ? budget : null,
      maxInputBytes: settings.maxInputBytes,
    });
  }

  async run() {
    const judgment = await this.picking.judge({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      nodeId,
      now,
    });
    await this.picking.settle({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      nodeId,
      judgment,
      now,
    });
    return judgment;
  }

  latest() {
    return this.pickSets.latest({
      workspaceId: foundingWorkspaceId,
      nodeId,
    });
  }

  async spent(): Promise<number> {
    return this.spend.spentSince({
      workspaceId: foundingWorkspaceId,
      since: new Date('2026-11-01T00:00:00Z'),
    });
  }
}
