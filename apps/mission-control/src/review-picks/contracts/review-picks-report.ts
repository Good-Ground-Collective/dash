import { z } from 'zod';

import {
  reviewPickSchema,
  reviewPickSetStatusSchema,
} from '#src/review-picks/contracts/review-pick-set.ts';

const reportedPickSchema = reviewPickSchema.omit({ hunkId: true });

export const reviewPicksReportSchema = z.object({
  configured: z
    .boolean()
    .describe('Whether this Dash has an OpenAI key, which picking needs.'),
  budget: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/u)
      .describe('The budget month, YYYY-MM, in the workspace’s time zone.'),
    spentUsd: z
      .number()
      .nonnegative()
      .describe('Spend on picking lines this month, failed attempts included.'),
    capUsd: z.number().nonnegative(),
    reached: z
      .boolean()
      .describe(
        'Whether what is left of the cap no longer covers another call, so no lines are picked until the next month.',
      ),
    resetsAt: z.iso.datetime().describe('When the next budget month starts.'),
  }),
  stoppedBecause: z
    .enum(['not_configured', 'monthly_budget_used'])
    .nullable()
    .describe('Why lines are not being picked. `null` while they are.'),
  headSha: z.string().describe('The pull request’s head commit now.'),
  picks: z
    .object({
      status: reviewPickSetStatusSchema,
      headSha: z.string().describe('The head commit the lines were picked at.'),
      outdated: z
        .boolean()
        .describe('Whether the pull request has a newer head than `headSha`.'),
      pickedAt: z.iso.datetime(),
      truncated: z
        .boolean()
        .describe('Whether the model saw only part of the diff.'),
      picks: z.array(reportedPickSchema),
    })
    .nullable()
    .describe('`null` while the pull request has no pick set.'),
});

export const reviewPicksBudgetReportSchema = reviewPicksReportSchema.pick({
  configured: true,
  budget: true,
  stoppedBecause: true,
});

export const reviewPicksQueuedSchema = z.object({
  status: z.literal('queued'),
});

/** `GET /review-picks/:pullId`: the lines picked for a pull request and where the monthly budget for picking stands. */
export type ReviewPicksReport = z.infer<typeof reviewPicksReportSchema>;

/** `GET /review-picks/budget`: where the monthly budget for picking stands, for Settings, which has no pull request to read. */
export type ReviewPicksBudgetReport = z.infer<
  typeof reviewPicksBudgetReportSchema
>;
