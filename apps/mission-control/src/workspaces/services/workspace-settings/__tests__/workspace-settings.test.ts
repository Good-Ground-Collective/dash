import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import {
  InMemoryWorkspaceSettingsRepository,
  testBudgetDefaults,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import { StoredWorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const workspaceId = '30000000-0000-4000-8000-000000000001';
const unowned = '30000000-0000-4000-8000-000000000002';
const none: WorkspaceSettingOverrides = {
  briefingMonthlyBudgetMicroUsd: null,
  summaryMonthlyBudgetMicroUsd: null,
  mentionMonthlyBudgetMicroUsd: null,
  reviewPickMonthlyBudgetMicroUsd: null,
  briefingHours: null,
  timeZone: null,
};
const defaults = {
  ...testBudgetDefaults,
  briefingHours: [7, 9, 12, 17],
  timeZone: 'Europe/London',
};

class OwnedInLondon {
  static settings(): StoredWorkspaceSettings {
    return new StoredWorkspaceSettings({
      repository: new InMemoryWorkspaceSettingsRepository({
        ownerTimeZones: { [workspaceId]: 'Europe/London' },
      }),
      budgetDefaults: testBudgetDefaults,
    });
  }
}

describe('a workspace’s effective settings', () => {
  it('gives every default to a workspace that saved nothing', async () => {
    await expect(
      OwnedInLondon.settings().effective({ workspaceId }),
    ).resolves.toEqual({
      defaults,
      overrides: none,
      effective: defaults,
    });
  });

  it('falls back to the fallback zone when the workspace has no owner', async () => {
    const view = await OwnedInLondon.settings().effective({
      workspaceId: unowned,
    });

    expect(view.defaults.timeZone).toBe('America/New_York');
    expect(view.effective.timeZone).toBe('America/New_York');
  });

  it.each([
    ['briefingMonthlyBudgetMicroUsd', 0],
    ['summaryMonthlyBudgetMicroUsd', 1],
    ['mentionMonthlyBudgetMicroUsd', 2],
    ['reviewPickMonthlyBudgetMicroUsd', 3],
    ['briefingHours', [0, 23]],
    ['timeZone', 'Asia/Tokyo'],
  ] as const)(
    'applies an override of %s and leaves the rest default',
    async (name, value) => {
      const service = OwnedInLondon.settings();

      await service.put({
        workspaceId,
        overrides: { ...none, [name]: value },
      });

      await expect(service.effective({ workspaceId })).resolves.toEqual({
        defaults,
        overrides: { ...none, [name]: value },
        effective: { ...defaults, [name]: value },
      });
    },
  );
});

describe('saving a workspace’s settings', () => {
  it('stores briefing hours sorted and without repeats', async () => {
    const service = OwnedInLondon.settings();

    await service.put({
      workspaceId,
      overrides: { ...none, briefingHours: [17, 8, 17, 0, 8] },
    });

    const view = await service.effective({ workspaceId });
    expect(view.overrides.briefingHours).toEqual([0, 8, 17]);
  });

  it('clears an override put back to null', async () => {
    const service = OwnedInLondon.settings();
    await service.put({
      workspaceId,
      overrides: { ...none, summaryMonthlyBudgetMicroUsd: 7 },
    });

    await service.put({ workspaceId, overrides: none });

    await expect(service.effective({ workspaceId })).resolves.toMatchObject({
      overrides: none,
      effective: defaults,
    });
  });

  it.each([
    ['a negative budget', { briefingMonthlyBudgetMicroUsd: -1 }],
    ['a fraction of a micro-USD', { mentionMonthlyBudgetMicroUsd: 0.5 }],
    ['an hour below 0', { briefingHours: [-1] }],
    ['an hour above 23', { briefingHours: [9, 24] }],
    ['an empty hour list', { briefingHours: [] }],
    ['an unknown zone', { timeZone: 'Mars/Olympus_Mons' }],
    ['a UTC offset for a zone', { timeZone: '+05:00' }],
  ])('rejects %s and saves nothing', async (_case, change) => {
    const service = OwnedInLondon.settings();

    await expect(
      service.put({ workspaceId, overrides: { ...none, ...change } }),
    ).rejects.toBeInstanceOf(ZodError);

    const view = await service.effective({ workspaceId });
    expect(view.overrides).toEqual(none);
  });
});
