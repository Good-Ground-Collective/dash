import type {
  GithubFeedMyPullRequest,
  GithubFeedPullRequest,
} from '#lib/api/github-feed-contracts.ts';

/** Which of the person's feed lists a pull request was found in. */
export type PullSource = 'mine' | 'review' | 'merged';

/** A pull request from the stored feed, with the list it came from. Only the person's own pull requests carry named failing checks. */
export type FoundPull =
  | { source: 'mine'; pull: GithubFeedMyPullRequest }
  | { source: 'review' | 'merged'; pull: GithubFeedPullRequest };

/** What the pull request page got: the pull request, or `failed` when Mission Control didn't send the feed. */
export type PullViewState =
  { status: 'loaded'; found: FoundPull } | { status: 'failed' };
