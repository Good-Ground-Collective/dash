import { z } from 'zod';

/** What a review request carries about the person's snooze of it, and nothing else in the feed does. */
export const githubFeedSnoozeFields = {
  snoozedUntil: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When the person’s snooze of this request ends. Null when it is not snoozed, or the pull request has a new head since.',
    ),
};
