import {
  pullRequestReviewEventSchema,
  pullRequestReviewStateSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

export const pullReviewInputSchema = z
  .object({
    userId: z.uuid(),
    id: z.string().min(1).describe('The GitHub node id the feed item carries.'),
    event: pullRequestReviewEventSchema,
    body: z
      .string()
      .max(65_536)
      .optional()
      .describe(
        'Required, and not blank, to request changes or comment. Optional to approve.',
      ),
    commitId: z
      .string()
      .min(1)
      .describe('The head commit the person saw when they decided.'),
    idempotencyKey: z
      .uuid()
      .describe(
        'One per review the person means to post, kept across retries.',
      ),
  })
  .superRefine((input, context) => {
    if (input.event !== 'APPROVE' && (input.body ?? '').trim() === '') {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'A review that requests changes or comments needs a body.',
      });
    }
  });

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
