import { z } from 'zod';

import { pullRequestReviewStateSchema } from '#src/contracts/pull-request-details/pull-request-details-records.ts';
import {
  pullRequestNumberSchema,
  repositoryFullNameSchema,
} from '#src/contracts/pull-request/pull-request-identity.ts';

export const pullRequestReviewEventSchema = z
  .enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT'])
  .describe('What the person decides. Always sent, never left to a default.');

export const pullRequestReviewBodySchema = z
  .string()
  .max(65_536)
  .optional()
  .describe(
    'Required, and not blank, to request changes or comment. Optional to approve.',
  );

export const pullRequestReviewCommitShaSchema = z
  .string()
  .regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/u)
  .describe(
    'The head commit the person saw, so an approval never covers commits pushed after.',
  );

const reviewFieldsSchema = z.object({
  repository: repositoryFullNameSchema,
  number: pullRequestNumberSchema,
  event: pullRequestReviewEventSchema,
  body: pullRequestReviewBodySchema,
  commitSha: pullRequestReviewCommitShaSchema,
});

/** Refuses a review that requests changes or comments without a body, on `['body']`. */
export function reviewBodyValidator(
  submission: { event: string; body?: string | undefined },
  context: z.RefinementCtx,
): void {
  if (submission.event !== 'APPROVE' && (submission.body ?? '').trim() === '') {
    context.addIssue({
      code: 'custom',
      path: ['body'],
      message: 'A review that requests changes or comments needs a body.',
    });
  }
}

/** A review one person posts, with the token that credits it to them. */
export const pullRequestReviewSubmissionSchema = reviewFieldsSchema
  .extend({
    accessToken: z
      .string()
      .min(1)
      .describe('The person’s own token, in the clear, for this post only.'),
  })
  .superRefine(reviewBodyValidator);

/** A review posted with the token a person gave for a guest connection, under the same rules. */
export const guestPullRequestReviewSubmissionSchema = reviewFieldsSchema
  .extend({
    connectionId: z
      .uuid()
      .describe(
        'The connection the token belongs to. Providers keep what they remember between reads under it and never share it with another connection.',
      ),
    token: z
      .string()
      .min(1)
      .describe('The person’s token, in the clear, for this post only.'),
  })
  .superRefine(reviewBodyValidator);

export const submittedPullRequestReviewSchema = z.object({
  id: z.string().min(1),
  state: pullRequestReviewStateSchema.extract([
    'APPROVED',
    'CHANGES_REQUESTED',
    'COMMENTED',
  ]),
  url: z.url(),
  submittedAt: z.iso.datetime({ offset: true }),
});

export type PullRequestReviewEvent = z.infer<
  typeof pullRequestReviewEventSchema
>;
export type PullRequestReviewSubmission = z.infer<
  typeof pullRequestReviewSubmissionSchema
>;
export type GuestPullRequestReviewSubmission = z.infer<
  typeof guestPullRequestReviewSubmissionSchema
>;
export type SubmittedPullRequestReview = z.infer<
  typeof submittedPullRequestReviewSchema
>;
