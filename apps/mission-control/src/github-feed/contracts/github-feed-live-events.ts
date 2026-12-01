import { z } from 'zod';

/** Sent to the person who made a GitHub connection once a read has stored its records, so their open pages show the feed as GitHub now has it without a reload. */
export const githubFeedSyncedEventType = 'github.feed.synced';

export const githubFeedSyncedEventSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .describe('The connection whose GitHub records were read'),
});
