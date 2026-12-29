import { z } from 'zod';

import { timeZoneSchema } from '#src/auth/definitions/time-zones/time-zones.ts';

const budgetMicroUsdSchema = z.int().nonnegative();

export const briefingHoursSchema = z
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
  briefingModel: z.string().min(1).nullable(),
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
  /** The models `briefingModel` may name, the default first. */
  allowedBriefingModels: string[];
}

const budgetUsdSchema = z
  .number()
  .nonnegative()
  .max(Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000))
  .describe('A monthly budget in US dollars.');

/** What a workspace chooses for itself as it crosses the wire. `null` takes the default. */
export const workspaceSettingOverridesInUsdSchema = z.object({
  briefingMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  summaryMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  mentionMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  reviewPickMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  briefingModel: z
    .string()
    .min(1)
    .nullable()
    .describe('One of the allowed briefing models.'),
  briefingHours: briefingHoursSchema.nullable(),
  timeZone: timeZoneSchema
    .nullable()
    .describe('The IANA time zone the workspace keeps its dates in.'),
});

export type WorkspaceSettingOverridesInUsd = z.output<
  typeof workspaceSettingOverridesInUsdSchema
>;

const workspaceSettingValuesInUsdSchema = z.object({
  briefingMonthlyBudgetUsd: z.number(),
  summaryMonthlyBudgetUsd: z.number(),
  mentionMonthlyBudgetUsd: z.number(),
  reviewPickMonthlyBudgetUsd: z.number(),
  briefingModel: z.string(),
  briefingHours: z.array(z.int()),
  timeZone: z.string(),
});

export type WorkspaceSettingValuesInUsd = z.output<
  typeof workspaceSettingValuesInUsdSchema
>;

/**
 * The body of `GET` and `PUT /api/workspaces/settings`: a `WorkspaceSettingsView` in US dollars.
 */
export const workspaceSettingsViewInUsdSchema = z.object({
  defaults: workspaceSettingValuesInUsdSchema,
  overrides: workspaceSettingValuesInUsdSchema.extend({
    briefingMonthlyBudgetUsd: z.number().nullable(),
    summaryMonthlyBudgetUsd: z.number().nullable(),
    mentionMonthlyBudgetUsd: z.number().nullable(),
    reviewPickMonthlyBudgetUsd: z.number().nullable(),
    briefingModel: z.string().nullable(),
    briefingHours: z.array(z.int()).nullable(),
    timeZone: z.string().nullable(),
  }),
  effective: workspaceSettingValuesInUsdSchema,
  allowedBriefingModels: z
    .array(z.string())
    .describe('The models `briefingModel` may name, the default first.'),
});
