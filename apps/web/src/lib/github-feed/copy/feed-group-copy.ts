import type { FeedGroup, FeedGroupKey } from '#lib/github-feed/feed-view.ts';
import {
  reviewGroupCopy,
  reviewQueueEmptyCopy,
} from '#lib/review-queue/review-request-groups.ts';

/** The title and empty-state line of each group a GitHub page tab shows. */
export const groupCopy = {
  reviewRequests: reviewQueueEmptyCopy,
  ...reviewGroupCopy,
  changesRequested: {
    title: 'Changes requested',
    empty: 'No pull requests have changes requested.',
  },
  checksFailing: {
    title: 'Checks failing',
    empty: 'No pull requests have failing checks.',
  },
  readyToMerge: {
    title: 'Ready to merge',
    empty: 'No pull requests are ready to merge.',
  },
  waitingOnReview: {
    title: 'Waiting on review',
    empty: 'No pull requests are waiting on review.',
  },
  myPullRequests: {
    title: 'My pull requests',
    empty: 'You have no open pull requests.',
  },
  assignedIssues: {
    title: 'Assigned issues',
    empty: 'No open issues are assigned to you.',
  },
} satisfies Record<FeedGroupKey, Omit<FeedGroup, 'rows' | 'key'>>;
