import type { FailingCheckSet } from '#lib/github-feed/ci-types.ts';
import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';

/** A pull request from the stored feed, with the list it came from. Only the person's own pull requests carry named failing checks. */
export type FoundPull =
  | { source: 'mine'; pull: GithubFeedMyPullRequest }
  | { source: 'review' | 'merged'; pull: GithubFeedPullRequest };

/** What the pull request page got: the pull request, or `failed` when Mission Control didn't send the feed. */
export type PullViewState =
  { status: 'loaded'; found: FoundPull } | { status: 'failed' };

/** Where a review request sits in the review queue, and why. */
export interface PullPlacement {
  group: string;
  reason: string | null;
}

/** How the pull request's checks add up. */
export interface PullChecksSummary {
  headline: string;
  counts: { label: string; value: number }[];
  /** What the failing-checks button opens. `null` unless an open pull request has failing checks. */
  failing: FailingCheckSet | null;
}

export interface PullReviewer {
  name: string;
  kind: 'person' | 'team';
}
