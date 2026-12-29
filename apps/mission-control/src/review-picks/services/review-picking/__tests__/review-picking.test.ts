import type { PullRequestDiff } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type {
  PullDiffRead,
  PullDiffReader,
} from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import { ReviewPickRequesterLeftError } from '#src/review-picks/errors.ts';
import { InMemoryReviewPickSets } from '#src/review-picks/__tests__/support/in-memory-review-pick-sets.ts';
import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPickDiffs } from '#src/review-picks/__tests__/support/review-pick-diffs.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import {
  BudgetedReviewPicking,
  type ReviewPicking,
} from '#src/review-picks/services/review-picking/review-picking.ts';
import { OpenAiReviewPicker } from '#src/review-picks/services/review-picker/review-picker.ts';
import { FakeOpenAi } from '#src/spend/__tests__/support/fake-open-ai.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const graceId = '00000000-0000-4000-8000-00000000000a';
const nodeId = 'PR_kwDOacme1';
const now = new Date('2026-11-26T12:00:00.000Z');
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
  monthlyBudgetUsd: z.number().default(10),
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

class Rig {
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
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone: 'America/New_York' }),
      settings: { monthlyBudgetUsd: parsed.monthlyBudgetUsd },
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

describe('BudgetedReviewPicking judging', () => {
  it('says not_configured without settings, without reading the diff or storing anything', async () => {
    const rig = new Rig({ openai: new FakeOpenAi(), configured: false });

    await expect(rig.run()).resolves.toEqual({ status: 'not_configured' });

    expect(rig.diffs.reads).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('says budget_reached once what is left no longer covers a worst-case call', async () => {
    const openai = new FakeOpenAi();
    const rig = new Rig({ openai, monthlyBudgetUsd: 0.001 });

    await expect(rig.run()).resolves.toEqual({ status: 'budget_reached' });

    expect(openai.requests).toEqual([]);
    expect(rig.diffs.reads).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('stores nothing when it only judges', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [{ ref: 'h1', reason: 'Charges before checking stock.' }],
      },
    });
    const rig = new Rig({ openai });

    await rig.picking.judge({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      nodeId,
      now,
    });

    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toBeNull();
  });

  it('reads the diff at the byte cap from settings', async () => {
    const openai = new FakeOpenAi().replyWithDraft({ draft: { picks: [] } });
    const rig = new Rig({ openai });

    await rig.run();

    expect(rig.diffs.reads).toEqual([
      {
        workspaceId: foundingWorkspaceId,
        userId: graceId,
        nodeId,
        maxBytes: 120_000,
      },
    ]);
  });
});

describe('BudgetedReviewPicking for someone who left', () => {
  it('reads no diff and makes no call once the person is no longer in the workspace', async () => {
    const openai = new FakeOpenAi();
    const rig = new Rig({ openai });
    rig.members.leave({ userId: graceId, workspaceId: foundingWorkspaceId });

    await expect(rig.run()).rejects.toThrow(ReviewPickRequesterLeftError);

    expect(rig.diffs.reads).toEqual([]);
    expect(openai.requests).toEqual([]);
  });
});

describe('BudgetedReviewPicking settling', () => {
  it('meters the call and stores the picks at the head the diff was read at', async () => {
    const openai = new FakeOpenAi().replyWithDraft({
      draft: {
        picks: [
          { ref: 'h3', reason: 'Charges before checking stock.' },
          { ref: 'h8', reason: 'Not a real hunk.' },
        ],
      },
    });
    const rig = new Rig({
      openai,
      diff: ReviewPickDiffs.diff(ReviewPickDiffs.twoFiles().files, {
        truncated: true,
      }),
    });

    await rig.run();

    expect(openai.requests[0]?.input).toContain('"ref":"h3"');
    expect(rig.spend.recorded).toEqual([
      expect.objectContaining({
        userId: graceId,
        pullRequestNodeId: nodeId,
        headSha: 'abc123',
        model: 'gpt-test-2026-11-01',
        costMicroUsd: 200,
        spentAt: now,
      }),
    ]);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'picked',
      headSha: 'abc123',
      truncated: true,
      dropped: 1,
      model: 'gpt-test-2026-11-01',
      failure: null,
      pickedAt: now,
      picks: [
        {
          path: 'src/checkout.ts',
          reason: 'Charges before checking stock.',
        },
      ],
    });
  });
});

describe('BudgetedReviewPicking settling other outcomes', () => {
  it('stores an empty set for a diff with no hunks, with no call and no spend', async () => {
    const openai = new FakeOpenAi();
    const rig = new Rig({
      openai,
      diff: ReviewPickDiffs.diff([ReviewPickDiffs.file('logo.png', [])]),
    });

    await expect(rig.run()).resolves.toMatchObject({ status: 'empty' });

    expect(openai.requests).toEqual([]);
    expect(rig.spend.recorded).toEqual([]);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'empty',
      picks: [],
      headSha: 'abc123',
      model: null,
    });
  });

  it('stores a failed call as failed, with its reason and its spend', async () => {
    const openai = new FakeOpenAi().replyRefusal({
      usage: {
        inputTokens: 2_000_000,
        cachedTokens: 0,
        outputTokens: 0,
        reasoningTokens: 0,
      },
    });
    const rig = new Rig({ openai });

    await expect(rig.run()).resolves.toMatchObject({
      status: 'failed',
      reason: 'refused',
    });

    await expect(rig.spent()).resolves.toBe(200_000);
    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'refused',
      picks: [],
    });
  });
});

describe('BudgetedReviewPicking settling failures', () => {
  it('settles a body that is not JSON as an unreadable failure instead of rejecting', async () => {
    const rig = new Rig({ openai: new FakeOpenAi().replyWithMalformedBody() });

    await expect(rig.run()).resolves.toMatchObject({
      status: 'failed',
      reason: 'unreadable',
    });

    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'unreadable',
    });
  });

  it('replaces the stored set when the pull request is picked again', async () => {
    const openai = new FakeOpenAi()
      .replyWithDraft({ draft: { picks: [{ ref: 'h1', reason: 'First.' }] } })
      .replyWithError(500);
    const rig = new Rig({ openai });

    await rig.run();
    await rig.run();

    await expect(rig.latest()).resolves.toMatchObject({
      status: 'failed',
      failure: 'provider',
    });
    await expect(rig.spent()).resolves.toBe(200);
  });
});
