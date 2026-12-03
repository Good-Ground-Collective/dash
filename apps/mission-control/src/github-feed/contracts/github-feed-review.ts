import { z } from 'zod';

import { reviewBotStateSchema } from '#src/github-feed/contracts/github-records.ts';

const sizeSchema = z
  .object({
    additions: z.int().nonnegative(),
    deletions: z.int().nonnegative(),
    changedFiles: z.int().nonnegative(),
  })
  .nullable()
  .describe('Null when the provider reported no size for the pull request.');

const botReviewSchema = z
  .object({
    state: reviewBotStateSchema,
    submittedAt: z.iso.datetime({ offset: true }),
    current: z
      .boolean()
      .describe(
        'True when the review was left on the pull request’s current head commit. False means it is for an older push.',
      ),
  })
  .nullable()
  .describe(
    'The latest review by one of the connection’s listed review bots. Null when none of them has left one.',
  );

/** What a feed pull request says about its size and the review bot's verdict. */
export const githubFeedReviewFields = {
  size: sizeSchema,
  botReview: botReviewSchema,
};
