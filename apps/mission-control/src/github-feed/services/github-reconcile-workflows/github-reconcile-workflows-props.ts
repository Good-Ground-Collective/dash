import { z } from 'zod';

import type { GithubReconcile } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { GithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import {
  IgnoringReviewRequestWatch,
  type ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import type { GithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';

export const githubReconcileWorkflowsPropsSchema = z.object({
  reconcile: z.custom<GithubReconcile>(),
  syncRequests:
    z.custom<
      Pick<GithubSyncRequests, 'requestedSince' | 'connectionIdsAwaitingRead'>
    >(),
  announcement: z.custom<GithubFeedAnnouncement>(),
  reviewRequests: z
    .custom<ReviewRequestWatch>()
    .default(() => new IgnoringReviewRequestWatch())
    .describe('Told which open pull requests an owner is asked to review.'),
  readTimeoutMs: z
    .number()
    .positive()
    .default(10 * 60_000)
    .describe(
      'Longest a connection read may run once started; past it the read is cancelled, so a hung read cannot keep later reads of that connection from being enqueued.',
    ),
  minReadGapMs: z
    .number()
    .nonnegative()
    .default(60_000)
    .describe(
      "Least time from one read of a connection starting to a follow-up read of it starting, so steady webhook traffic neither spends the installation's GitHub rate limit nor keeps the queue's two slots busy.",
    ),
});
