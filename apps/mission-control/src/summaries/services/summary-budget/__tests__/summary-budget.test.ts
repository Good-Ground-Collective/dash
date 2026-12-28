import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';

import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { InMemorySummarySpend } from '#src/summaries/__tests__/support/in-memory-summaries.ts';
import { SpendSummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';

const tokens = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };

class Budgets {
  static async spent(props: {
    costMicroUsd: number;
    at: string;
  }): Promise<InMemorySummarySpend> {
    const spend = new InMemorySummarySpend();
    await spend.record({
      workspaceId: foundingWorkspaceId,
      userId: '00000000-0000-4000-8000-00000000000a',
      status: 'written',
      model: null,
      tokens,
      costMicroUsd: props.costMicroUsd,
      spentAt: new Date(props.at),
    });
    return spend;
  }

  static over(spend: InMemorySummarySpend): SpendSummaryBudget {
    return new SpendSummaryBudget({
      spend,
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone: 'America/New_York' }),
      settings: { monthlyBudgetUsd: 5 },
      worstCaseMicroUsd: 400,
    });
  }
}

describe('SpendSummaryBudget', () => {
  const now = new Date('2026-11-26T12:00:00.000Z');

  it('has room while what is spent plus one more summary at its worst stays within the cap', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 4_999_600,
      at: '2026-11-10T12:00:00.000Z',
    });

    await expect(Budgets.over(spend).standing({ now })).resolves.toEqual({
      month: '2026-11',
      spentMicroUsd: 4_999_600,
      capMicroUsd: 5_000_000,
      reached: false,
      resetsAt: new Date('2026-12-01T05:00:00.000Z'),
    });
  });

  it('is reached once another summary at its worst could pass the cap', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 4_999_601,
      at: '2026-11-10T12:00:00.000Z',
    });

    await expect(Budgets.over(spend).standing({ now })).resolves.toMatchObject({
      reached: true,
    });
  });

  it('starts again with the owner’s next month', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 5_000_000,
      at: '2026-11-30T12:00:00.000Z',
    });

    await expect(
      Budgets.over(spend).standing({
        now: new Date('2026-12-01T06:00:00.000Z'),
      }),
    ).resolves.toMatchObject({
      month: '2026-12',
      spentMicroUsd: 0,
      reached: false,
    });
  });
});
