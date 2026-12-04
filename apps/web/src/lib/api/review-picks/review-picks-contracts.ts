import { z } from 'zod';

const timestampSchema = z.coerce.date();

export const reviewPickLineSchema = z.object({
  kind: z.enum(['context', 'added', 'removed']),
  text: z.string(),
});

export const reviewPickSchema = z.object({
  path: z.string(),
  header: z.string(),
  newStart: z.int().nonnegative(),
  newEnd: z.int().nonnegative(),
  reason: z.string(),
  lines: z.array(reviewPickLineSchema),
  moreLines: z
    .int()
    .nonnegative()
    .describe('How many lines of the hunk are left out of `lines`.'),
});

export const reviewPickSetSchema = z.object({
  status: z.enum(['picked', 'empty', 'failed']),
  headSha: z.string().describe('The head commit the lines were picked at.'),
  outdated: z
    .boolean()
    .describe('Whether the pull request has a newer head than `headSha`.'),
  pickedAt: timestampSchema,
  truncated: z
    .boolean()
    .describe('Whether the model saw only part of the diff.'),
  picks: z.array(reviewPickSchema),
});

const configuredSchema = z
  .boolean()
  .describe('Whether this Dash has an OpenAI key, which picking needs.');

const stoppedBecauseSchema = z
  .enum(['not_configured', 'monthly_budget_used'])
  .nullable()
  .describe('Why lines are not being picked. `null` while they are.');

export const reviewPicksReportSchema = z.object({
  configured: configuredSchema,
  budget: z.object({
    reached: z
      .boolean()
      .describe('Whether no lines are picked until the next month.'),
    resetsAt: timestampSchema.describe('When the next budget month starts.'),
  }),
  stoppedBecause: stoppedBecauseSchema,
  headSha: z.string().describe('The pull request’s head commit now.'),
  picks: reviewPickSetSchema
    .nullable()
    .describe('`null` while the pull request has no pick set.'),
});

export const reviewPicksBudgetReportSchema = z.object({
  configured: configuredSchema,
  budget: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/u)
      .describe('The budget month, YYYY-MM, in the owner’s time zone.'),
    spentUsd: z.number().nonnegative(),
    capUsd: z.number().nonnegative(),
    reached: z.boolean(),
    resetsAt: timestampSchema.describe('When the next budget month starts.'),
  }),
  stoppedBecause: stoppedBecauseSchema,
});

export const reviewPicksQueuedSchema = z.object({
  status: z.literal('queued'),
});

export const reviewPicksReadyEventSchema = z.object({
  pullRequestNodeId: z.string().min(1),
  outcome: z.enum([
    'picked',
    'empty',
    'failed',
    'budget_reached',
    'not_configured',
  ]),
});

export type ReviewPickLine = z.infer<typeof reviewPickLineSchema>;
export type ReviewPick = z.infer<typeof reviewPickSchema>;
export type ReviewPickSet = z.infer<typeof reviewPickSetSchema>;
export type ReviewPicksReport = z.infer<typeof reviewPicksReportSchema>;
/** `GET /review-picks/budget`: where the monthly budget for picking stands. */
export type ReviewPicksBudgetReport = z.infer<
  typeof reviewPicksBudgetReportSchema
>;
export type ReviewPicksQueued = z.infer<typeof reviewPicksQueuedSchema>;
export type ReviewPicksReadyEvent = z.infer<typeof reviewPicksReadyEventSchema>;
