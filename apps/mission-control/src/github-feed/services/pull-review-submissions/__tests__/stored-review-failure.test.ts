import {
  GuestTokenRejectedError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  PullRequestReviewForbiddenError,
  PullRequestReviewRefusedError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubAuthorizeAgainError } from '#src/connections/errors.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import {
  connectionId,
  PullReviewStateSetup,
  reviewHeadSha,
} from '#src/github-feed/__tests__/support/pull-reviews/pull-review-state-setup.ts';
import { firstKey } from '#src/github-feed/__tests__/support/pull-reviews/pull-review-submissions-setup.ts';
import type { PullReviewSubmissionRow } from '#src/github-feed/contracts/pull-reviews/pull-review-submission.ts';
import {
  PullRequestGuestTokenUnreadableError,
  PullRequestUnavailableError,
} from '#src/github-feed/errors.ts';
import { ReviewFailureTranslation } from '#src/github-feed/services/pull-review-submissions/review-failure-translation.ts';
import { StoredReviewFailure } from '#src/github-feed/services/pull-review-submissions/stored-review-failure.ts';

const repository = 'acme-labs/app';

/** Failed review records as the repository stores them. */
class Rows {
  static failed(
    errorCode: string,
    connectionKind: 'owned' | 'guest' = 'owned',
  ): PullReviewSubmissionRow {
    return {
      id: '40000000-0000-4000-8000-000000000001',
      userId: adaId,
      idempotencyKey: firstKey,
      pullRequestId: 'PR_7',
      connectionId,
      connectionKind,
      repository,
      number: 7,
      event: 'APPROVE',
      body: null,
      commitId: reviewHeadSha,
      postedAs: 'Ada-Example',
      status: 'failed',
      githubReviewId: null,
      githubReviewUrl: null,
      errorCode,
      requestedAt: new Date('2026-12-03T12:00:00Z'),
      finishedAt: new Date('2026-12-03T12:00:05Z'),
    };
  }
}

const translated = [
  {
    code: 'GITHUB_AUTHORIZE_AGAIN',
    kind: 'owned',
    failure: new GithubAuthorizeAgainError(),
  },
  {
    code: 'REVIEW_NOT_PERMITTED',
    kind: 'owned',
    failure: new PullRequestReviewForbiddenError({
      repository,
      missingPermission: true,
    }),
  },
  {
    code: 'REVIEW_NOT_PERMITTED',
    kind: 'guest',
    failure: new PullRequestReviewForbiddenError({
      repository,
      missingPermission: true,
    }),
  },
  {
    code: 'PULL_REQUEST_FORBIDDEN',
    kind: 'owned',
    failure: new PullRequestReviewForbiddenError({
      repository,
      missingPermission: false,
    }),
  },
  {
    code: 'PULL_REQUEST_NOT_FOUND',
    kind: 'owned',
    failure: new PullRequestNotFoundError({ repository, number: 7 }),
  },
  {
    code: 'PULL_REQUEST_RATE_LIMITED',
    kind: 'owned',
    failure: new PullRequestRateLimitedError({
      repository,
      resetAt: new Date('2026-12-03T13:00:00Z'),
    }),
  },
  {
    code: 'REVIEW_REFUSED',
    kind: 'owned',
    failure: new PullRequestReviewRefusedError({
      repository,
      reason: 'other',
      message: 'Unprocessable',
    }),
  },
  {
    code: 'REVIEW_OWN_PULL_REQUEST',
    kind: 'owned',
    failure: new PullRequestReviewRefusedError({
      repository,
      reason: 'own-pull-request',
      message: 'Can not approve your own pull request',
    }),
  },
  {
    code: 'GUEST_TOKEN_REJECTED',
    kind: 'guest',
    failure: new GuestTokenRejectedError({ provider: 'github' }),
  },
  {
    code: 'GUEST_TOKEN_UNREADABLE',
    kind: 'guest',
    failure: new PullRequestGuestTokenUnreadableError(),
  },
  {
    code: 'PULL_REQUEST_UNAVAILABLE',
    kind: 'guest',
    failure: new PullRequestUnavailableError({ cause: undefined }),
  },
  {
    code: 'REVIEW_OUTCOME_UNKNOWN',
    kind: 'owned',
    failure: new Error('connection lost'),
  },
] as const;

describe('StoredReviewFailure rebuilding what the translator answered', () => {
  it.each(translated)(
    'answers $code for a $kind row as the translator did',
    ({ code, kind, failure }) => {
      const target =
        kind === 'owned'
          ? PullReviewStateSetup.owned()
          : PullReviewStateSetup.guest();
      const original = ReviewFailureTranslation.of(failure, target);

      const stored = StoredReviewFailure.of(Rows.failed(code, kind));

      expect(original.code).toBe(code);
      expect(stored).toMatchObject({
        code: original.code,
        statusCode: 'statusCode' in original ? original.statusCode : undefined,
      });
    },
  );

  it('answers an unrecognised code as an unknown outcome', () => {
    expect(
      StoredReviewFailure.of(Rows.failed('SOMETHING_FROM_A_LATER_BUILD')),
    ).toMatchObject({ statusCode: 503, code: 'REVIEW_OUTCOME_UNKNOWN' });
  });
});
