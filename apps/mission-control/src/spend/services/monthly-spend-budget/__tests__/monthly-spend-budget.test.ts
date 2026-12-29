import { describe, expect, it } from 'vitest';

import { MonthlySpendBudget } from '#src/spend/services/monthly-spend-budget/monthly-spend-budget.ts';
import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import {
  InMemoryWorkspaceSettingsRepository,
  noOverrides,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';

const newYork = '00000000-0000-4000-8000-0000000000a0';
const tokyo = '00000000-0000-4000-8000-0000000000b0';

/** A budget of 10 USD by default over the workspace settings, with what each workspace spent. */
class Budgets {
  readonly asked: { workspaceId: string; since: Date }[] = [];
  readonly settings = InMemoryWorkspaceSettingsRepository.settings({
    summaryMonthlyBudgetMicroUsd: 10_000_000,
  });

  async choose(props: {
    workspaceId: string;
    timeZone: string;
    capMicroUsd?: number;
  }): Promise<void> {
    await this.settings.put({
      workspaceId: props.workspaceId,
      overrides: {
        ...noOverrides,
        timeZone: props.timeZone,
        summaryMonthlyBudgetMicroUsd: props.capMicroUsd ?? null,
      },
    });
  }

  spent(microUsd: number): MonthlySpendBudget {
    return new MonthlySpendBudget({
      spend: {
        spentSince: async (props) => {
          this.asked.push(props);
          return microUsd;
        },
      },
      timeZones: new SettingsWorkspaceTimeZoneReader({
        settings: this.settings,
      }),
      cap: {
        capMicroUsd: async (props) =>
          (await this.settings.effective(props)).effective
            .summaryMonthlyBudgetMicroUsd,
      },
      worstCaseMicroUsd: 2_000,
    });
  }
}

const now = new Date('2026-11-26T12:00:00.000Z');

describe('MonthlySpendBudget', () => {
  it('has room while what is spent plus one more call at its worst stays within the cap', async () => {
    const budgets = new Budgets();
    await budgets.choose({
      workspaceId: newYork,
      timeZone: 'America/New_York',
    });

    await expect(
      budgets.spent(9_998_000).standing({ now, workspaceId: newYork }),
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
      new Budgets().spent(9_998_001).standing({ now, workspaceId: newYork }),
    ).resolves.toMatchObject({ reached: true });
  });
});

describe('MonthlySpendBudget across workspaces', () => {
  it('meters each against its own cap, in the month of its own zone', async () => {
    const budgets = new Budgets();
    await budgets.choose({
      workspaceId: newYork,
      timeZone: 'America/New_York',
      capMicroUsd: 1_000_000,
    });
    await budgets.choose({
      workspaceId: tokyo,
      timeZone: 'Asia/Tokyo',
      capMicroUsd: 3_000_000,
    });
    const budget = budgets.spent(2_000_000);

    const standings = [
      await budget.standing({ now, workspaceId: newYork }),
      await budget.standing({ now, workspaceId: tokyo }),
    ];

    expect(standings).toMatchObject([
      { capMicroUsd: 1_000_000, reached: true },
      { capMicroUsd: 3_000_000, reached: false },
    ]);
    expect(budgets.asked).toEqual([
      { workspaceId: newYork, since: new Date('2026-11-01T04:00:00.000Z') },
      { workspaceId: tokyo, since: new Date('2026-10-31T15:00:00.000Z') },
    ]);
  });

  it('applies a changed cap to the next call', async () => {
    const budgets = new Budgets();
    const budget = budgets.spent(2_000_000);
    const before = await budget.standing({ now, workspaceId: newYork });

    await budgets.choose({
      workspaceId: newYork,
      timeZone: 'UTC',
      capMicroUsd: 1_000_000,
    });
    const after = await budget.standing({ now, workspaceId: newYork });

    expect([before, after]).toMatchObject([
      { capMicroUsd: 10_000_000, reached: false },
      { capMicroUsd: 1_000_000, reached: true },
    ]);
  });

  it('uses the default cap for a workspace with no settings row', async () => {
    const budgets = new Budgets();
    await budgets.choose({
      workspaceId: newYork,
      timeZone: 'UTC',
      capMicroUsd: 1_000_000,
    });

    await expect(
      budgets.spent(0).standing({ now, workspaceId: tokyo }),
    ).resolves.toMatchObject({ capMicroUsd: 10_000_000 });
  });
});
