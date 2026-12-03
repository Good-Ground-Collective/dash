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

/** What the review queue reads of a feed pull request beyond the common fields: its size, the review bot's verdict, whether a bot opened it, and whether its checks could be read. */
export const githubFeedReviewFields = {
  size: sizeSchema,
  botReview: botReviewSchema,
  authorIsBot: z
    .boolean()
    .describe(
      'True when GitHub reports the author as a bot or its login ends in `[bot]`, such as a dependency bot.',
    ),
  checksUnreadable: z
    .boolean()
    .describe(
      'True when GitHub refused to show the head commit’s checks to the connection that read them, so null `checks` means unknown rather than none.',
    ),
};
