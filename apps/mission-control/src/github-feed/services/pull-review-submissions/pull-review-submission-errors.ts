import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';

/** Fastify answers with `statusCode` and `code`. The pull request has new commits since the person opened it, so reviewing now would cover commits they haven't seen. */
export class ReviewHeadMovedError extends Error {
  override name = 'ReviewHeadMovedError';
  readonly statusCode = 409;
  readonly code = 'REVIEW_HEAD_MOVED';

  constructor() {
    super(
      'This pull request has new commits since you opened it. Reload it to review the latest.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. A guest token posts as whoever added it, so nobody else may review with it. */
export class ReviewGuestTokenNotYoursError extends Error {
  override name = 'ReviewGuestTokenNotYoursError';
  readonly statusCode = 403;
  readonly code = 'REVIEW_GUEST_TOKEN_NOT_YOURS';

  constructor(props: { owner: string }) {
    super(PullReviewPermissionWording.guestTokenNotYours(props.owner));
  }
}

/** Fastify answers with `statusCode` and `code`. A review posted with this token would come from a GitHub account other than the one the person linked. */
export class ReviewTokenLoginMismatchError extends Error {
  override name = 'ReviewTokenLoginMismatchError';
  readonly statusCode = 403;
  readonly code = 'REVIEW_TOKEN_LOGIN_MISMATCH';

  constructor(props: {
    owner: string;
    tokenLogin: string;
    linkedLogin: string;
  }) {
    super(PullReviewPermissionWording.tokenLoginMismatch(props));
  }
}

/** Fastify answers with `statusCode` and `code`. The same review is still being posted. */
export class ReviewInProgressError extends Error {
  override name = 'ReviewInProgressError';
  readonly statusCode = 409;
  readonly code = 'REVIEW_IN_PROGRESS';

  constructor() {
    super(
      'This review is still being posted. Reload the pull request in a moment to see it.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewOwnPullRequestError extends Error {
  override name = 'ReviewOwnPullRequestError';
  readonly statusCode = 422;
  readonly code = 'REVIEW_OWN_PULL_REQUEST';

  constructor(props: { cause?: unknown } = {}) {
    super(
      "You can't approve or request changes on your own pull request. You can still comment.",
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewNotOpenError extends Error {
  override name = 'ReviewNotOpenError';
  readonly statusCode = 422;
  readonly code = 'REVIEW_NOT_OPEN';

  constructor() {
    super('Only open pull requests can be reviewed from Dash.');
  }
}

/** Fastify answers with `statusCode` and `code`. `via` names what lacks the permission, so the message says how to grant it. */
export class ReviewNotPermittedError extends Error {
  override name = 'ReviewNotPermittedError';
  readonly statusCode = 403;
  readonly code = 'REVIEW_NOT_PERMITTED';

  constructor(props: {
    via: 'installation' | 'guest-token';
    owner: string;
    cause?: unknown;
  }) {
    super(
      props.via === 'installation'
        ? PullReviewPermissionWording.installation(props.owner)
        : PullReviewPermissionWording.guestToken(props.owner),
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub understood the review and won't take it; the message is GitHub's, shown as it is. */
export class ReviewRefusedError extends Error {
  override name = 'ReviewRefusedError';
  readonly statusCode = 422;
  readonly code = 'REVIEW_REFUSED';

  constructor(props: { message: string; cause?: unknown }) {
    super(props.message, { cause: props.cause });
  }
}

/** Fastify answers with `statusCode` and `code`. The person posted too many reviews in a short time. */
export class ReviewThrottledError extends Error {
  override name = 'ReviewThrottledError';
  readonly statusCode = 429;
  readonly code = 'REVIEW_THROTTLED';
  readonly retryAfterSeconds: number;

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `You have posted a lot of reviews in a short time. Try again in ${String(props.retryAfterSeconds)} seconds.`,
    );
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}

/** Fastify answers with `statusCode` and `code`. The call to GitHub ended without a clear answer, so the review may be posted and Dash never retries it. */
export class ReviewOutcomeUnknownError extends Error {
  override name = 'ReviewOutcomeUnknownError';
  readonly statusCode = 503;
  readonly code = 'REVIEW_OUTCOME_UNKNOWN';

  constructor(props: { cause?: unknown } = {}) {
    super(
      'GitHub may already have your review. Reload the pull request and check its reviews before trying again.',
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. The key was already used for a different review, so answering from it would hand back someone else's outcome. */
export class ReviewKeyReusedError extends Error {
  override name = 'ReviewKeyReusedError';
  readonly statusCode = 422;
  readonly code = 'REVIEW_KEY_REUSED';

  constructor() {
    super(
      'This request key was already used for a different review. Start the review again.',
    );
  }
}
