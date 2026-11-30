import { z } from 'zod';

export const summaryBudgetSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/u)
    .describe('The budget month, YYYY-MM, in the owner’s time zone.'),
  spentUsd: z
    .number()
    .nonnegative()
    .describe(
      'Spend on session summaries this month, failed attempts included.',
    ),
  capUsd: z.number().nonnegative(),
  reached: z
    .boolean()
    .describe(
      'Whether what is left of the cap no longer covers another summary.',
    ),
});

export const summaryStoppedReasonSchema = z.enum([
  'not_configured',
  'monthly_budget_used',
]);

/** `GET` and `PUT /summaries/settings` on Mission Control. */
export const summarySettingsSchema = z.object({
  configured: z
    .boolean()
    .describe('Whether this Dash has an OpenAI key, which summaries need.'),
  enabled: z
    .boolean()
    .describe('The signed-in person’s choice. Off until they turn it on.'),
  budget: summaryBudgetSchema,
  stoppedBecause: summaryStoppedReasonSchema
    .nullable()
    .describe(
      'Why summaries are not being written even though the person turned them on. `null` while they are running, or while the person has them off.',
    ),
});

export type SummaryBudget = z.infer<typeof summaryBudgetSchema>;
export type SummaryStoppedReason = z.infer<typeof summaryStoppedReasonSchema>;
export type SummarySettings = z.infer<typeof summarySettingsSchema>;
