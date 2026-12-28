import { describe, expect, it } from 'vitest';

import { FixedOwnerTimeZone } from '#src/spend/__tests__/support/fixed-owner-time-zone.ts';
import { MonthlySpendBudget } from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';

class Budgets {
  static over(props: { spent: number; asked?: Date[] }) {
    return new MonthlySpendBudget({
      spend: {
        async spentAcrossWorkspaces({ since }) {
          props.asked?.push(since);
          return props.spent;
        },
      },
      ownerTimeZone: new FixedOwnerTimeZone({ timeZone: 'America/New_York' }),
      monthlyBudgetUsd: 10,
      worstCaseMicroUsd: 2_000,
    });
  }
}

describe('MonthlySpendBudget', () => {
  const now = new Date('2026-11-26T12:00:00.000Z');

  it('has room while what is spent plus one more call at its worst stays within the cap', async () => {
    await expect(
      Budgets.over({ spent: 9_998_000 }).standing({ now }),
    ).resolves.toEqual({
      month: '2026-11',
      spentMicroUsd: 9_998_000,
      capMicroUsd: 10_000_000,
      reached: false,
      resetsAt: new Date('2026-12-01T05:00:00.000Z'),
    });
  });

  it('is reached once another call at its worst could pass the cap', async () => {
    await expect(
      Budgets.over({ spent: 9_998_001 }).standing({ now }),
    ).resolves.toMatchObject({ reached: true });
  });

  it('reads spend from local midnight on the 1st in the owner’s zone', async () => {
    const asked: Date[] = [];

    await Budgets.over({ spent: 0, asked }).standing({ now });

    expect(asked).toEqual([new Date('2026-11-01T04:00:00.000Z')]);
  });
});
