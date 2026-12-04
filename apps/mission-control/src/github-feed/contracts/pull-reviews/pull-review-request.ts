import {
  pullRequestReviewBodySchema,
  pullRequestReviewCommitShaSchema,
  pullRequestReviewEventSchema,
  pullRequestReviewStateSchema,
  reviewBodyValidator,
} from '@dash/integrations-core';
import { z } from 'zod';

export const pullReviewInputSchema = z
  .object({
    userId: z.uuid(),
    id: z.string().min(1).describe('The GitHub node id the feed item carries.'),
    event: pullRequestReviewEventSchema,
    body: pullRequestReviewBodySchema,
    commitId: pullRequestReviewCommitShaSchema,
    idempotencyKey: z
      .uuid()
      .describe(
        'Kept across retries of the same attempt, while it is pending or answered REVIEW_OUTCOME_UNKNOWN. After any other failure a new key is needed to try again.',
      ),
  })
  .superRefine(reviewBodyValidator);

export const pullReviewResultSchema = z.object({
  submissionId: z.uuid(),
  event: pullRequestReviewEventSchema,
  state: pullRequestReviewStateSchema.extract([
    'APPROVED',
    'CHANGES_REQUESTED',
    'COMMENTED',
  ]),
  url: z.url(),
  submittedAt: z.iso.datetime({ offset: true }),
  postedAs: z
    .string()
    .describe('The GitHub login the review was posted under.'),
});

export type PullReviewInput = z.input<typeof pullReviewInputSchema>;
export type PullReviewResult = z.infer<typeof pullReviewResultSchema>;
