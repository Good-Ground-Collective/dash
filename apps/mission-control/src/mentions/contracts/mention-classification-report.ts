import { z } from 'zod';

export const mentionClassificationReportSchema = z.object({
  configured: z
    .boolean()
    .describe('Whether this Dash has an OpenAI key, which judging needs.'),
  budget: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/u)
      .describe('The budget month, YYYY-MM, in the workspace’s time zone.'),
    spentUsd: z
      .number()
      .nonnegative()
      .describe(
        'Spend on judging mentions this month, failed attempts included.',
      ),
    capUsd: z.number().nonnegative(),
    reached: z
      .boolean()
      .describe(
        'Whether what is left of the cap no longer covers another call, so mentions are shown unjudged until the next month.',
      ),
  }),
  stoppedBecause: z
    .enum(['not_configured', 'monthly_budget_used'])
    .nullable()
    .describe(
      'Why mentions are being shown without being judged. `null` while they are judged.',
    ),
});

/** `GET /mentions/classification`: where judging mentions and its monthly budget stand. */
export type MentionClassificationReport = z.infer<
  typeof mentionClassificationReportSchema
>;
