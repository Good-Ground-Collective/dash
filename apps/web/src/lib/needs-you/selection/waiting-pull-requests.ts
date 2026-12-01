import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';
import { type FeedRow, FeedRows } from '#lib/github-feed/feed-rows.ts';
import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';

/** The pull requests waiting on the viewer: open ones awaiting their review, and their own open ones whose checks fail. */
export class WaitingPullRequests {
  /** Newest first. A pull request that merged or closed is never listed, even when a stale read still calls it open. Empty when there is no feed. */
  static of(state: GithubFeedState | null): FeedRow[] {
    if (state === null || state.status === 'failed') return [];
    const { reviewRequests, myPullRequests, recentMerges } = state.feed;
    const landed = new Set(recentMerges.map((pull) => pull.id));
    const waiting = (pull: GithubFeedPullRequest): boolean =>
      pull.state === 'open' && pull.mergedAt === null && !landed.has(pull.id);

    const reviews = reviewRequests
      .filter((pull) => waiting(pull))
      .map((pull) => WaitingPullRequests.reviewWaiting(pull));
    const failing = myPullRequests
      .filter((pull) => waiting(pull) && pull.checks?.state === 'failure')
      .map((pull) => WaitingPullRequests.failingChecks(pull));

    return [...reviews, ...failing].toSorted(
      (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
    );
  }

  /** Leads with “Review” and keeps the “Draft” badge, so a draft doesn't read as ready to review. */
  private static reviewWaiting(pull: GithubFeedPullRequest): FeedRow {
    const row = FeedRows.reviewRequest(pull);
    return {
      ...row,
      badges: [{ label: 'Review', tone: 'warn' }, ...row.badges],
    };
  }

  /** “2 checks failing” is all the row needs to say; the review state waits until CI passes. */
  private static failingChecks(pull: GithubFeedMyPullRequest): FeedRow {
    const checks = FeedRows.pullChecks(pull);
    return {
      ...FeedRows.myPullRequest(pull),
      badges: checks === null ? [] : [checks],
    };
  }
}
