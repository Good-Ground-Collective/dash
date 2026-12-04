import type {
  GuestPullRequestDiffQuery,
  PullRequestDiff,
  PullRequestDiffQuery,
} from '#src/contracts/pull-request-diff/pull-request-diff-records.ts';

/**
 * Reads one pull request’s changed files as hunks by repository and number through one
 * installation of the provider’s app, stopping at `maxBytes` of patch text. Rejects with
 * `PullRequestNotFoundError` when the provider has no such pull request or the app can’t
 * see its repository, `PullRequestForbiddenError` when the app lacks the permission, and
 * `PullRequestRateLimitedError` when the provider is limiting the app’s calls.
 */
export interface PullRequestDiffReader {
  read(query: PullRequestDiffQuery): Promise<PullRequestDiff>;
}

/**
 * The same read with a token a person gave. Rejects with `PullRequestNotFoundError` when
 * the provider has no such pull request or the token can’t see its repository,
 * `PullRequestForbiddenError` when the token lacks the permission,
 * `TrackerRateLimitedError` when the provider is limiting the token’s calls,
 * `GuestTokenRejectedError` when the provider no longer accepts the token, and
 * `GuestTokenUnavailableError` when the provider can’t be reached.
 */
export interface GuestPullRequestDiffReader {
  read(query: GuestPullRequestDiffQuery): Promise<PullRequestDiff>;
}
