import { z } from 'zod';

/** What a review request carries about the viewer's snooze of it, and nothing else in the feed does. */
export const snoozeFields = {
  snoozedUntil: z.coerce
    .date()
    .nullable()
    .default(null)
    .describe(
      'When the viewer’s snooze of this request ends. Null when it is not snoozed, or the pull request has a new head since.',
    ),
};
