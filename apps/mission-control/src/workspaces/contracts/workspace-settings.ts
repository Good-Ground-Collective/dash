import { z } from 'zod';

import { timeZoneSchema } from '#src/auth/definitions/time-zones/time-zones.ts';

const budgetMicroUsdSchema = z.int().nonnegative();

const briefingHoursSchema = z
  .array(z.int().min(0).max(23))
  .min(1)
  .transform((hours) => [...new Set(hours)].sort((a, b) => a - b))
  .describe(
    'The hours of the day, on each person’s own clock, at which the briefing is written.',
  );

/** What a workspace chose for itself. `null` takes the default. */
export const workspaceSettingOverridesSchema = z.object({
  briefingMonthlyBudgetMicroUsd: budgetMicroUsdSchema.nullable(),
  summaryMonthlyBudgetMicroUsd: budgetMicroUsdSchema.nullable(),
  mentionMonthlyBudgetMicroUsd: budgetMicroUsdSchema.nullable(),
  reviewPickMonthlyBudgetMicroUsd: budgetMicroUsdSchema.nullable(),
  briefingHours: briefingHoursSchema.nullable(),
  timeZone: timeZoneSchema
    .nullable()
    .describe('The IANA time zone the workspace keeps its dates in.'),
});

export type WorkspaceSettingOverrides = z.output<
  typeof workspaceSettingOverridesSchema
>;

export type WorkspaceSettingValues = {
  [Name in keyof WorkspaceSettingOverrides]: NonNullable<
    WorkspaceSettingOverrides[Name]
  >;
};

export interface WorkspaceSettingsView {
  defaults: WorkspaceSettingValues;
  overrides: WorkspaceSettingOverrides;
  /** Each value's override where one is set, and its default otherwise. */
  effective: WorkspaceSettingValues;
}
