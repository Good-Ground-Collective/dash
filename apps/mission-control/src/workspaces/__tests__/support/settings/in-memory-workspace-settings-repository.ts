import { z } from 'zod';

import type { MonthlyBudgetDefaults } from '#src/platform/definitions/config/budget-defaults-environment.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import type { WorkspaceSettingsRepository } from '#src/workspaces/repositories/workspace-settings/workspace-settings-repository.ts';
import { StoredWorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

export const testBudgetDefaults: MonthlyBudgetDefaults = {
  briefingMonthlyBudgetMicroUsd: 100_000_000,
  summaryMonthlyBudgetMicroUsd: 5_000_000,
  mentionMonthlyBudgetMicroUsd: 6_000_000,
  reviewPickMonthlyBudgetMicroUsd: 10_000_000,
};

/** A workspace that takes every default. */
export const noOverrides: WorkspaceSettingOverrides = {
  briefingMonthlyBudgetMicroUsd: null,
  summaryMonthlyBudgetMicroUsd: null,
  mentionMonthlyBudgetMicroUsd: null,
  reviewPickMonthlyBudgetMicroUsd: null,
  briefingHours: null,
  timeZone: null,
};

const inMemoryWorkspaceSettingsRepositoryPropsSchema = z.object({
  ownerTimeZones: z
    .record(z.string(), z.string())
    .default({})
    .describe('Each workspace’s oldest owner’s zone, by workspace id.'),
});

export class InMemoryWorkspaceSettingsRepository implements WorkspaceSettingsRepository {
  private readonly ownerTimeZones: Record<string, string>;
  private readonly rows = new Map<string, WorkspaceSettingOverrides>();

  constructor(
    props: z.input<typeof inMemoryWorkspaceSettingsRepositoryPropsSchema>,
  ) {
    this.ownerTimeZones =
      inMemoryWorkspaceSettingsRepositoryPropsSchema.parse(
        props,
      ).ownerTimeZones;
  }

  async get(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingOverrides | null> {
    return this.rows.get(props.workspaceId) ?? null;
  }

  async put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void> {
    this.rows.set(props.workspaceId, props.overrides);
  }

  /** Drops every override, as a new deployment holds none. */
  clear(): void {
    this.rows.clear();
  }

  async oldestOwnerTimeZone(props: {
    workspaceId: string;
  }): Promise<string | null> {
    return this.ownerTimeZones[props.workspaceId] ?? null;
  }

  /** The settings service over an empty repository, with `budgetDefaults` over the test ones. */
  static settings(
    budgetDefaults: Partial<MonthlyBudgetDefaults> = {},
  ): StoredWorkspaceSettings {
    return new StoredWorkspaceSettings({
      repository: new InMemoryWorkspaceSettingsRepository({}),
      budgetDefaults: { ...testBudgetDefaults, ...budgetDefaults },
    });
  }
}
