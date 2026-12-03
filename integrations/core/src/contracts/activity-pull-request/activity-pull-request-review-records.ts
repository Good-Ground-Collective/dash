import { z } from 'zod';

export const activityPullRequestSizeSchema = z.object({
  additions: z.int().nonnegative(),
  deletions: z.int().nonnegative(),
  changedFiles: z.int().nonnegative(),
});

export const activityReviewSchema = z.object({
  login: z.string().min(1),
  bot: z
    .boolean()
    .describe('Whether the reviewer is a GitHub App or other bot account.'),
  state: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED', 'DISMISSED']),
  commitSha: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The commit the review was left on. Null when the provider no longer has it, for example after a force-push.',
    ),
  submittedAt: z.iso.datetime({ offset: true }),
});

export const activityLatestReviewsSchema = z
  .array(activityReviewSchema)
  .describe(
    'Each reviewer’s latest submitted review. Empty when the provider was not asked for reviews, as on merged pull requests.',
  );

export type ActivityPullRequestSize = z.infer<
  typeof activityPullRequestSizeSchema
>;
export type ActivityReview = z.infer<typeof activityReviewSchema>;
