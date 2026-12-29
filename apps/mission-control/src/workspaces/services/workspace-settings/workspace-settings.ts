import { z } from 'zod';

import { IanaTimeZones } from '#src/auth/definitions/time-zones/time-zones.ts';
import { defaultBriefingHours } from '#src/briefing/services/briefing-schedule/briefing-schedule.ts';
import {
  type WorkspaceSettingOverrides,
  workspaceSettingOverridesSchema,
  type WorkspaceSettingsView,
  type WorkspaceSettingValues,
} from '#src/workspaces/contracts/workspace-settings.ts';
import { BriefingModelNotOfferedError } from '#src/workspaces/errors.ts';
import type { WorkspaceSettingsRepository } from '#src/workspaces/repositories/workspace-settings/workspace-settings-repository.ts';

const storedWorkspaceSettingsPropsSchema = z.object({
  repository: z.custom<WorkspaceSettingsRepository>(),
  budgetDefaults: z.object({
    briefingMonthlyBudgetMicroUsd: z.int().nonnegative(),
    summaryMonthlyBudgetMicroUsd: z.int().nonnegative(),
    mentionMonthlyBudgetMicroUsd: z.int().nonnegative(),
    reviewPickMonthlyBudgetMicroUsd: z.int().nonnegative(),
  }),
  briefingModels: z
    .tuple([z.string().min(1)], z.string().min(1))
    .describe('The models a workspace may pick, the default first.'),
});

export interface WorkspaceSettings {
  /**
   * The workspace's defaults, what it overrides, and the values that therefore apply. A saved
   * briefing model that is no longer offered counts as not overridden.
   */
  effective(props: { workspaceId: string }): Promise<WorkspaceSettingsView>;
  /**
   * Replaces the workspace's overrides, where `null` goes back to the default. Briefing hours are
   * kept sorted and without repeats. Rejects with a `ZodError`, and saves nothing, when a value
   * is not one a workspace can hold, or with `BriefingModelNotOfferedError` for a briefing
   * model that isn't offered.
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

  private readonly briefingModels: z.output<
    typeof storedWorkspaceSettingsPropsSchema
  >['briefingModels'];

  constructor(props: z.input<typeof storedWorkspaceSettingsPropsSchema>) {
    const parsed = storedWorkspaceSettingsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.budgetDefaults = parsed.budgetDefaults;
    this.briefingModels = parsed.briefingModels;
  }

  async effective(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingsView> {
    const ownerTimeZone = await this.repository.oldestOwnerTimeZone(props);
    const defaults: WorkspaceSettingValues = {
      ...this.budgetDefaults,
      briefingModel: this.briefingModels[0],
      briefingHours: [...defaultBriefingHours],
      timeZone: ownerTimeZone ?? IanaTimeZones.FALLBACK,
    };
    const overrides = await this.overridesOf(props);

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
        briefingModel: overrides.briefingModel ?? defaults.briefingModel,
        briefingHours: overrides.briefingHours ?? defaults.briefingHours,
        timeZone: overrides.timeZone ?? defaults.timeZone,
      },
      allowedBriefingModels: [...this.briefingModels],
    };
  }

  async put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void> {
    const overrides = workspaceSettingOverridesSchema.parse(props.overrides);
    if (
      overrides.briefingModel !== null &&
      !this.briefingModels.includes(overrides.briefingModel)
    ) {
      throw new BriefingModelNotOfferedError();
    }

    await this.repository.put({ workspaceId: props.workspaceId, overrides });
  }

  /** What the workspace saved, less a briefing model the deployment has since stopped offering. */
  private async overridesOf(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingOverrides> {
    const saved = await this.repository.get(props);
    if (saved === null) {
      return {
        briefingMonthlyBudgetMicroUsd: null,
        summaryMonthlyBudgetMicroUsd: null,
        mentionMonthlyBudgetMicroUsd: null,
        reviewPickMonthlyBudgetMicroUsd: null,
        briefingModel: null,
        briefingHours: null,
        timeZone: null,
      };
    }
    const offered =
      saved.briefingModel !== null &&
      this.briefingModels.includes(saved.briefingModel);
    return { ...saved, briefingModel: offered ? saved.briefingModel : null };
  }
}
