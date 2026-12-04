import { z } from 'zod';

export const pullReviewEventSchema = z.enum([
  'APPROVE',
  'REQUEST_CHANGES',
  'COMMENT',
]);

export const reviewBlockCodes = [
  'not-open',
  'authorize-again',
  'installation-missing-permission',
  'guest-token-missing-permission',
  'guest-token-unreadable',
  'own-pull-request',
] as const;

export const reviewActionSchema = z.object({
  allowed: z.boolean(),
  reason: z
    .object({
      code: z.enum(reviewBlockCodes),
      message: z.string().describe('Written to be shown as it is.'),
    })
    .nullable(),
});

/** What `GET /integrations/github/pulls/:id/review-state` on Mission Control answers. */
export const pullReviewStateDataSchema = z.object({
  pullRequestId: z.string(),
  connectionKind: z.enum(['owned', 'guest']),
  postsAs: z
    .string()
    .nullable()
    .describe('Null when the login a review would post as is not known.'),
  headSha: z.string().describe('The head commit a review would carry.'),
  actions: z.object({
    approve: reviewActionSchema,
    requestChanges: reviewActionSchema,
    comment: reviewActionSchema,
  }),
});

/** The body of `POST /integrations/github/pulls/:id/reviews`. */
export const pullReviewSubmissionSchema = z.object({
  event: pullReviewEventSchema,
  body: z
    .string()
    .optional()
    .describe('Required for REQUEST_CHANGES and COMMENT.'),
  commitId: z.string().min(1).describe('The head commit the person saw.'),
  idempotencyKey: z
    .uuid()
    .describe('Reused when the same review is sent again, so it posts once.'),
});

/** What `POST /integrations/github/pulls/:id/reviews` answers once GitHub has the review. */
export const pullReviewResultSchema = z.object({
  submissionId: z.string(),
  event: pullReviewEventSchema,
  state: z
    .string()
    .describe('GitHub’s state for the review, such as APPROVED.'),
  url: z.string().describe('Where the review is on GitHub.'),
  submittedAt: z.string(),
  postedAs: z.string(),
});

export type PullReviewEvent = z.infer<typeof pullReviewEventSchema>;
export type ReviewAction = z.infer<typeof reviewActionSchema>;
export type PullReviewStateData = z.infer<typeof pullReviewStateDataSchema>;
export type PullReviewSubmission = z.infer<typeof pullReviewSubmissionSchema>;
export type PullReviewResult = z.infer<typeof pullReviewResultSchema>;
