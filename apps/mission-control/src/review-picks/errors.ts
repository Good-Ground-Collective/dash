import type { ReviewPickFailureReason } from '#src/review-picks/contracts/review-pick-set.ts';
import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';

export class ReviewPickRetentionNotRegisteredError extends Error {
  override name = 'ReviewPickRetentionNotRegisteredError';

  constructor() {
    super('Register the review pick spend retention workflow before using it');
  }
}

export class ReviewPickWorkflowsNotRegisteredError extends Error {
  override name = 'ReviewPickWorkflowsNotRegisteredError';

  constructor() {
    super('Register the review pick workflows before using them');
  }
}

const reasonMessages = {
  ceiling: 'The model used up the output token ceiling before it finished.',
  refused: 'The model declined to pick lines.',
  unreadable: 'The model’s answer was not a usable set of picks.',
  incomplete: 'The model stopped before it finished picking.',
  provider: 'The model provider could not be reached or rejected the request.',
} satisfies Record<ReviewPickFailureReason, string>;

/** Picking failed. Whatever the provider had already billed is carried so the attempt is metered. */
export class ReviewPickFailedError extends Error {
  override name = 'ReviewPickFailedError';
  readonly reason: ReviewPickFailureReason;
  readonly model: string | null;
  readonly tokens: OpenAiTokens;
  readonly costMicroUsd: number;

  constructor(props: {
    reason: ReviewPickFailureReason;
    model: string | null;
    tokens: OpenAiTokens;
    costMicroUsd: number;
    cause?: unknown;
  }) {
    super(reasonMessages[props.reason], { cause: props.cause });
    this.reason = props.reason;
    this.model = props.model;
    this.tokens = props.tokens;
    this.costMicroUsd = props.costMicroUsd;
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewPicksSignInRequiredError extends Error {
  override name = 'ReviewPicksSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read the lines picked for review.');
  }
}

/** Fastify answers with `statusCode` and `code`. The pull request is not in a repository one of the workspace's connections reads, or GitHub no longer has it. */
export class ReviewPicksPullRequestUnknownError extends Error {
  override name = 'ReviewPicksPullRequestUnknownError';
  readonly statusCode = 404;
  readonly code = 'PULL_REQUEST_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`You have no pull request ${props.id}`);
  }
}

/** Fastify answers with `statusCode` and `code`; the route adds `resetsAt` to the body. */
export class ReviewPicksBudgetUsedError extends Error {
  override name = 'ReviewPicksBudgetUsedError';
  readonly statusCode = 409;
  readonly code = 'REVIEW_PICKS_BUDGET_USED';
  readonly resetsAt: Date;

  constructor(props: { resetsAt: Date }) {
    super(
      `The month’s budget for picking lines is used up. Picking resumes ${props.resetsAt.toISOString()}.`,
    );
    this.resetsAt = props.resetsAt;
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewPicksNotConfiguredError extends Error {
  override name = 'ReviewPicksNotConfiguredError';
  readonly statusCode = 503;
  readonly code = 'REVIEW_PICKS_NOT_CONFIGURED';

  constructor() {
    super('This Dash has no OpenAI key, so it cannot pick lines.');
  }
}

/** Fastify answers with `statusCode` and `code`; the route adds `retry-after`. */
export class ReviewPicksRateLimitedError extends Error {
  override name = 'ReviewPicksRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'REVIEW_PICKS_RATE_LIMITED';
  readonly retryAfterSeconds: number;

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `You have asked for picks again many times in a short while. Try again in ${String(props.retryAfterSeconds)} seconds.`,
    );
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}

/** The person a run would be judged for is no longer in the workspace whose connections it would read. */
export class ReviewPickRequesterLeftError extends Error {
  override name = 'ReviewPickRequesterLeftError';

  constructor() {
    super('The person who asked is no longer in the workspace.');
  }
}
