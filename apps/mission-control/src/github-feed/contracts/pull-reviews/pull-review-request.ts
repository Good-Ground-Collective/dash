import {
  pullRequestReviewBodySchema,
  pullRequestReviewCommitShaSchema,
  pullRequestReviewEventSchema,
  pullRequestReviewStateSchema,
  reviewBodyValidator,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { ConnectionKind } from '#src/github-feed/contracts/github-records.ts';

const pullReviewFieldsSchema = z.object({
  event: pullRequestReviewEventSchema,
  body: pullRequestReviewBodySchema,
  commitId: pullRequestReviewCommitShaSchema,
  idempotencyKey: z
    .uuid()
    .describe(
      'Kept across retries of the same attempt, while it is pending or answered REVIEW_OUTCOME_UNKNOWN. After any other failure a new key is needed to try again.',
    ),
});

/** What a person sends to review a pull request. */
export const pullReviewBodySchema =
  pullReviewFieldsSchema.superRefine(reviewBodyValidator);

export const pullReviewInputSchema = pullReviewFieldsSchema
  .extend({
    userId: z.uuid(),
    workspaceId: z
      .uuid()
      .describe('The workspace whose connections may reach the pull request.'),
    id: z.string().min(1).describe('The GitHub node id the feed item carries.'),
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

/** What a submission knows beyond the HTTP answer: the connection that posted, and whether a key already used answered it. `connectionId` is null once the connection is gone. */
export interface PostedPullReview extends PullReviewResult {
  connectionId: string | null;
  connectionKind: ConnectionKind;
  replayed: boolean;
}
