import { describe, expect, it } from 'vitest';

import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';

const defaultSettings = {
  prices: {
    inputUsdPerMTok: 0.1,
    cachedInputUsdPerMTok: 0.01,
    outputUsdPerMTok: 0.5,
  },
  maxInputBytes: 120_000,
  maxOutputTokens: 1_000,
};

class Budgets {
  static async standingAfter(props: { spentMicroUsd: number }) {
    const spend = new InMemoryReviewPickSpend();
    await spend.record({
      userId: '00000000-0000-4000-8000-00000000000a',
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: props.spentMicroUsd,
      spentAt: new Date('2026-11-10T12:00:00.000Z'),
    });
    const budget = new SpendReviewPickBudget({
      spend,
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone: 'America/New_York' }),
      settings: { monthlyBudgetUsd: 10 },
      worstCaseMicroUsd:
        ReviewPicksModule.interimWorstCaseMicroUsd(defaultSettings),
    });
    return budget.standing({ now: new Date('2026-11-26T12:00:00.000Z') });
  }
}

describe('ReviewPicksModule.interimWorstCaseMicroUsd', () => {
  it('bounds a call at the diff cap as input tokens plus the output ceiling', () => {
    expect(ReviewPicksModule.interimWorstCaseMicroUsd(defaultSettings)).toBe(
      12_500,
    );
  });

  it('leaves room in a default budget until one more worst-case call could pass the cap', async () => {
    const room = await Budgets.standingAfter({
      spentMicroUsd: 10_000_000 - 12_500,
    });
    const over = await Budgets.standingAfter({
      spentMicroUsd: 10_000_000 - 12_500 + 1,
    });

    expect([room.reached, over.reached]).toEqual([false, true]);
  });
});

describe('InMemoryReviewPickSpend', () => {
  it('counts a duplicate record of the same pull request head and moment once', async () => {
    const spend = new InMemoryReviewPickSpend();
    const call = {
      userId: '00000000-0000-4000-8000-00000000000a',
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: null,
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      costMicroUsd: 500,
      spentAt: new Date('2026-11-10T12:00:00.000Z'),
    };

    await spend.record(call);
    await spend.record({ ...call, spentAt: new Date(call.spentAt) });

    await expect(
      spend.spentSince({ since: new Date('2026-11-01T00:00:00.000Z') }),
    ).resolves.toBe(500);
  });
});
