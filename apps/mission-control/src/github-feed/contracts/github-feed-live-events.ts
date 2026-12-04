import { pullRequestReviewEventSchema } from '@dash/integrations-core';
import { z } from 'zod';

/** Sent to the person who made a GitHub connection once a read has stored its records, so their open pages show the feed as GitHub now has it without a reload. */
export const githubFeedSyncedEventType = 'github.feed.synced';

export const githubFeedSyncedEventSchema = z.object({
  connectionId: z
    .string()
    .min(1)
    .describe('The connection whose GitHub records were read'),
});

/** Sent to the person when they snooze or unsnooze a review request, so their other devices show the feed as it now is. */
export const githubReviewSnoozeChangedEventType =
  'github.review-request.snoozed';

export const githubReviewSnoozeChangedEventSchema = z.object({
  pullRequestId: z.string().min(1),
  snoozedUntil: z.iso
    .datetime()
    .nullable()
    .describe('Null when the snooze was removed.'),
});

/** Sent to the person when Dash posted a review of theirs, so their open tabs refresh the queue and the pull request. */
export const githubPullRequestReviewedEventType =
  'github.pull-request.reviewed';

export const githubPullRequestReviewedEventSchema = z.object({
  pullRequestId: z.string().min(1),
  event: pullRequestReviewEventSchema,
});
