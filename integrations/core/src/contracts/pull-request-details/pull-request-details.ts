import type {
  GuestPullRequestDetailsQuery,
  PullRequestDetails,
  PullRequestDetailsQuery,
} from '#src/contracts/pull-request-details/pull-request-details-records.ts';

/**
 * Reads one pull request’s conversation, reviewers and linked issues by repository and
 * number through one installation of the provider’s app. Rejects with
 * `PullRequestNotFoundError` when the provider has no such pull request or the app can’t see
 * its repository, `PullRequestForbiddenError` when the app lacks the permission, and
 * `PullRequestRateLimitedError` when the provider is limiting the app’s calls.
 */
export interface PullRequestDetailsReader {
  read(query: PullRequestDetailsQuery): Promise<PullRequestDetails>;
}

/** The same read with a token a person gave. Rejects with the same errors. */
export interface GuestPullRequestDetailsReader {
  read(query: GuestPullRequestDetailsQuery): Promise<PullRequestDetails>;
}
