import { describe, expect, it } from 'vitest';

import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import {
  InMemoryWorkspaceSettingsRepository,
  testBriefingModels,
  testBudgetDefaults,
} from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { StoredWorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const chosen = 'f0000000-0000-4000-8000-00000000000a';
const unchosen = 'f0000000-0000-4000-8000-00000000000b';

class Readers {
  static async over() {
    const settings = new StoredWorkspaceSettings({
      repository: new InMemoryWorkspaceSettingsRepository({
        ownerTimeZones: {
          [chosen]: 'Europe/London',
          [unchosen]: 'Asia/Tokyo',
        },
      }),
      budgetDefaults: testBudgetDefaults,
      briefingModels: testBriefingModels,
    });
    await settings.put({
      workspaceId: chosen,
      overrides: {
        briefingMonthlyBudgetMicroUsd: null,
        summaryMonthlyBudgetMicroUsd: null,
        mentionMonthlyBudgetMicroUsd: null,
        reviewPickMonthlyBudgetMicroUsd: null,
        briefingModel: null,
        briefingHours: null,
        timeZone: 'America/New_York',
      },
    });
    return new SettingsWorkspaceTimeZoneReader({ settings });
  }
}

describe('SettingsWorkspaceTimeZoneReader', () => {
  it('reads the zone the workspace chose', async () => {
    const reader = await Readers.over();

    await expect(reader.zone({ workspaceId: chosen })).resolves.toBe(
      'America/New_York',
    );
  });

  it('reads the oldest owner’s zone while the workspace chose none', async () => {
    const reader = await Readers.over();

    await expect(reader.zone({ workspaceId: unchosen })).resolves.toBe(
      'Asia/Tokyo',
    );
  });
});
