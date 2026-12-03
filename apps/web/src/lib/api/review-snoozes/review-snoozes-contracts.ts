import { z } from 'zod';

/** What `PUT` and `DELETE /integrations/github/review-requests/:pullRequestId/snooze` on Mission Control answer. */
export const reviewSnoozeResultSchema = z.object({
  pullRequestId: z.string(),
  snoozedUntil: z
    .string()
    .nullable()
    .describe('When the snooze ends, or null once it is removed.'),
});

export type ReviewSnoozeResult = z.infer<typeof reviewSnoozeResultSchema>;
