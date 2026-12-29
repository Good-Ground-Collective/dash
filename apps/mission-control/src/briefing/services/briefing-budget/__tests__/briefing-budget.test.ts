import { describe, expect, it } from 'vitest';

import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import { InMemoryBriefingRepository } from '#src/briefing/__tests__/support/in-memory-briefings.ts';
import { WorkspaceBriefingBudget } from '#src/briefing/services/briefing-budget/briefing-budget.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('WorkspaceBriefingBudget', () => {
  it('stands the workspace’s own spend this month against its effective cap', async () => {
    const briefings = new InMemoryBriefingRepository();
    for (const [workspaceId, startedAt] of [
      [foundingWorkspaceId, '2026-11-30T14:59:59Z'],
      [foundingWorkspaceId, '2026-11-30T15:00:00Z'],
      [otherWorkspaceId, '2026-11-30T16:00:00Z'],
    ] as const) {
      await briefings.record(
        BriefingRuns.succeeded({
          workspaceId,
          startedAt: new Date(startedAt),
          costMicroUsd: 40_000,
        }),
      );
    }
    const budget = new WorkspaceBriefingBudget({
      briefings,
      workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
      workspaceTimeZones: new FixedWorkspaceTimeZones({
        zones: { [foundingWorkspaceId]: 'Asia/Tokyo' },
      }),
    });

    const standing = await budget.standing({
      workspaceId: foundingWorkspaceId,
      now: new Date('2026-12-10T00:00:00Z'),
    });

    expect(standing).toMatchObject({
      month: { label: '2026-12' },
      spentMicroUsd: 40_000,
      capMicroUsd: 100_000_000,
    });
  });
});
