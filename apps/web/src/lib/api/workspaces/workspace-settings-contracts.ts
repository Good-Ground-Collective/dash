import { z } from 'zod';

export const budgetUsdSchema = z
  .number('Enter a dollar amount')
  .nonnegative('A budget can’t be negative')
  .max(
    Math.floor(Number.MAX_SAFE_INTEGER / 1_000_000),
    'That budget is too big',
  )
  .describe('A monthly budget in US dollars.');

export const briefingHoursSchema = z
  .array(z.int().min(0).max(23))
  .min(1)
  .transform((hours) => [...new Set(hours)].sort((a, b) => a - b))
  .describe(
    'The hours of the day, on each person’s own clock, at which the briefing is written.',
  );

const zoneNamePattern = /^[A-Za-z][\w+-]*(?:\/[\w+-]+)*$/u;

/** A named IANA zone such as `Europe/London` or `UTC`. An offset such as `+05:00` isn't one. */
export const timeZoneSchema = z
  .string()
  .max(64, 'Not an IANA time zone name')
  .refine((name) => {
    if (!zoneNamePattern.test(name)) return false;
    try {
      Intl.DateTimeFormat('en-US', { timeZone: name });
      return true;
    } catch {
      return false;
    }
  }, 'Not an IANA time zone name')
  .describe('The IANA time zone the workspace keeps its dates in.');

/** The body of `PUT /api/workspaces/settings`, where `null` takes the default. */
export const workspaceSettingOverridesSchema = z.object({
  briefingMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  summaryMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  mentionMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  reviewPickMonthlyBudgetUsd: budgetUsdSchema.nullable(),
  briefingModel: z.string().min(1).nullable(),
  briefingHours: briefingHoursSchema.nullable(),
  timeZone: timeZoneSchema.nullable(),
});

const workspaceSettingValuesSchema = z.object({
  briefingMonthlyBudgetUsd: z.number(),
  summaryMonthlyBudgetUsd: z.number(),
  mentionMonthlyBudgetUsd: z.number(),
  reviewPickMonthlyBudgetUsd: z.number(),
  briefingModel: z.string(),
  briefingHours: z.array(z.int()),
  timeZone: z.string(),
});

/** The body `GET` and `PUT /api/workspaces/settings` answer with. */
export const workspaceSettingsViewSchema = z.object({
  defaults: workspaceSettingValuesSchema,
  overrides: workspaceSettingValuesSchema.extend({
    briefingMonthlyBudgetUsd: z.number().nullable(),
    summaryMonthlyBudgetUsd: z.number().nullable(),
    mentionMonthlyBudgetUsd: z.number().nullable(),
    reviewPickMonthlyBudgetUsd: z.number().nullable(),
    briefingModel: z.string().nullable(),
    briefingHours: z.array(z.int()).nullable(),
    timeZone: z.string().nullable(),
  }),
  effective: workspaceSettingValuesSchema,
  allowedBriefingModels: z
    .array(z.string())
    .describe('The models `briefingModel` may name, the default first.'),
});

export type WorkspaceSettingOverrides = z.output<
  typeof workspaceSettingOverridesSchema
>;
export type WorkspaceSettingsView = z.output<
  typeof workspaceSettingsViewSchema
>;
