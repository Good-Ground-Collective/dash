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
