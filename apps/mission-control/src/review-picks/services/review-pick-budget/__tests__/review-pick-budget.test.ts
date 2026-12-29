import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';

import { InMemoryReviewPickSpend } from '#src/review-picks/__tests__/support/in-memory-review-pick-spend.ts';
import { SpendReviewPickBudget } from '#src/review-picks/services/review-pick-budget/review-pick-budget.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';

const tokens = { input: 0, cachedInput: 0, output: 0, reasoning: 0 };

class Budgets {
  static async spent(props: {
    costMicroUsd: number;
    at: string;
  }): Promise<InMemoryReviewPickSpend> {
    const spend = new InMemoryReviewPickSpend();
    await spend.record({
      workspaceId: foundingWorkspaceId,
      userId: '00000000-0000-4000-8000-00000000000a',
      pullRequestNodeId: 'PR_1',
      headSha: 'abc123',
      model: null,
      tokens,
      costMicroUsd: props.costMicroUsd,
      spentAt: new Date(props.at),
    });
    return spend;
  }

  static over(spend: InMemoryReviewPickSpend): SpendReviewPickBudget {
    return new SpendReviewPickBudget({
      spend,
      timeZones: new FixedWorkspaceTimeZones({ fallback: 'America/New_York' }),
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
      worstCaseMicroUsd: 2_000,
    });
  }
}

describe('SpendReviewPickBudget', () => {
  const now = new Date('2026-11-26T12:00:00.000Z');

  it('has room while what is spent plus one more pick at its worst stays within the cap', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 9_998_000,
      at: '2026-11-10T12:00:00.000Z',
    });

    await expect(
      Budgets.over(spend).standing({ now, workspaceId: foundingWorkspaceId }),
    ).resolves.toEqual({
      month: '2026-11',
      spentMicroUsd: 9_998_000,
      capMicroUsd: 10_000_000,
      reached: false,
      resetsAt: new Date('2026-12-01T05:00:00.000Z'),
    });
  });

  it('is reached once another pick at its worst could pass the cap', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 9_998_001,
      at: '2026-11-10T12:00:00.000Z',
    });

    await expect(
      Budgets.over(spend).standing({ now, workspaceId: foundingWorkspaceId }),
    ).resolves.toMatchObject({
      reached: true,
    });
  });

  it('starts again with the workspace’s next month', async () => {
    const spend = await Budgets.spent({
      costMicroUsd: 10_000_000,
      at: '2026-11-30T12:00:00.000Z',
    });

    await expect(
      Budgets.over(spend).standing({
        now: new Date('2026-12-01T06:00:00.000Z'),
        workspaceId: foundingWorkspaceId,
      }),
    ).resolves.toMatchObject({
      month: '2026-12',
      spentMicroUsd: 0,
      reached: false,
      resetsAt: new Date('2027-01-01T05:00:00.000Z'),
    });
  });
});
