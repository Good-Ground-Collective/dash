import { z } from 'zod';

/** What one read says about the provider's budget for the app, for the reconcile that ran it. */
export const readBudgetFields = {
  cost: z
    .object({
      points: z.int().nonnegative(),
      remaining: z.int().nonnegative(),
      resetAt: z.iso.datetime({ offset: true }),
    })
    .optional()
    .describe(
      'What the read spent of the provider’s budget for the app and what was left, when the provider reports it.',
    ),
  readAgainAfter: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'Set when the read left the provider’s budget nearly spent: no further read of this installation should start before then.',
    ),
};

export const readBudgetReportSchema = z.object(readBudgetFields);

export type ReadBudgetReport = z.infer<typeof readBudgetReportSchema>;
