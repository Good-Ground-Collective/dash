import { z } from 'zod';

import { IanaTimeZones } from '#src/auth/definitions/time-zones/time-zones.ts';
import { defaultBriefingHours } from '#src/briefing/services/briefing-schedule/briefing-schedule.ts';
import {
  type WorkspaceSettingOverrides,
  workspaceSettingOverridesSchema,
  type WorkspaceSettingsView,
  type WorkspaceSettingValues,
} from '#src/workspaces/contracts/workspace-settings.ts';
import type { WorkspaceSettingsRepository } from '#src/workspaces/repositories/workspace-settings/workspace-settings-repository.ts';

const storedWorkspaceSettingsPropsSchema = z.object({
  repository: z.custom<WorkspaceSettingsRepository>(),
  budgetDefaults: z.object({
    briefingMonthlyBudgetMicroUsd: z.int().nonnegative(),
    summaryMonthlyBudgetMicroUsd: z.int().nonnegative(),
    mentionMonthlyBudgetMicroUsd: z.int().nonnegative(),
    reviewPickMonthlyBudgetMicroUsd: z.int().nonnegative(),
  }),
});

export interface WorkspaceSettings {
  /** The workspace's defaults, what it overrides, and the values that therefore apply. */
  effective(props: { workspaceId: string }): Promise<WorkspaceSettingsView>;
  /**
   * Replaces the workspace's overrides, where `null` goes back to the default. Briefing hours are
   * kept sorted and without repeats. Rejects with a `ZodError`, and saves nothing, when a value
   * is not one a workspace can hold.
   */
  put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void>;
}

export class StoredWorkspaceSettings implements WorkspaceSettings {
  private readonly repository: WorkspaceSettingsRepository;
  private readonly budgetDefaults: z.output<
    typeof storedWorkspaceSettingsPropsSchema
  >['budgetDefaults'];

  constructor(props: z.input<typeof storedWorkspaceSettingsPropsSchema>) {
    const parsed = storedWorkspaceSettingsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.budgetDefaults = parsed.budgetDefaults;
  }

  async effective(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingsView> {
    const ownerTimeZone = await this.repository.oldestOwnerTimeZone(props);
    const defaults: WorkspaceSettingValues = {
      ...this.budgetDefaults,
      briefingHours: [...defaultBriefingHours],
      timeZone: ownerTimeZone ?? IanaTimeZones.FALLBACK,
    };
    const overrides = (await this.repository.get(props)) ?? {
      briefingMonthlyBudgetMicroUsd: null,
      summaryMonthlyBudgetMicroUsd: null,
      mentionMonthlyBudgetMicroUsd: null,
      reviewPickMonthlyBudgetMicroUsd: null,
      briefingHours: null,
      timeZone: null,
    };

    return {
      defaults,
      overrides,
      effective: {
        briefingMonthlyBudgetMicroUsd:
          overrides.briefingMonthlyBudgetMicroUsd ??
          defaults.briefingMonthlyBudgetMicroUsd,
        summaryMonthlyBudgetMicroUsd:
          overrides.summaryMonthlyBudgetMicroUsd ??
          defaults.summaryMonthlyBudgetMicroUsd,
        mentionMonthlyBudgetMicroUsd:
          overrides.mentionMonthlyBudgetMicroUsd ??
          defaults.mentionMonthlyBudgetMicroUsd,
        reviewPickMonthlyBudgetMicroUsd:
          overrides.reviewPickMonthlyBudgetMicroUsd ??
          defaults.reviewPickMonthlyBudgetMicroUsd,
        briefingHours: overrides.briefingHours ?? defaults.briefingHours,
        timeZone: overrides.timeZone ?? defaults.timeZone,
      },
    };
  }

  async put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void> {
    await this.repository.put({
      workspaceId: props.workspaceId,
      overrides: workspaceSettingOverridesSchema.parse(props.overrides),
    });
  }
}
