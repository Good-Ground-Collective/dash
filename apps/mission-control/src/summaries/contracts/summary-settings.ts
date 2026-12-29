import { z } from 'zod';

export const summaryBudgetSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/u)
    .describe('The budget month, YYYY-MM, in the workspace’s time zone.'),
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
      'Whether what is left of the cap no longer covers another summary, so summarising has stopped until the next month.',
    ),
});

export type SummaryBudgetReport = z.infer<typeof summaryBudgetSchema>;

export const summarySettingsSchema = z.object({
  configured: z
    .boolean()
    .describe('Whether this Dash has an OpenAI key, which summaries need.'),
  enabled: z
    .boolean()
    .describe('The signed-in person’s choice. Off until they turn it on.'),
  budget: summaryBudgetSchema,
  stoppedBecause: z
    .enum(['not_configured', 'monthly_budget_used'])
    .nullable()
    .describe(
      'Why summaries are not being written even though the person turned them on. Null while they are running, or while the person has them off.',
    ),
});

export type SummarySettingsReport = z.infer<typeof summarySettingsSchema>;

export const summarySettingsUpdateSchema = z.object({
  enabled: z.boolean(),
});
