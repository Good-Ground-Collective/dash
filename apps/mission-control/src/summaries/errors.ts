import type { BriefingTokens } from '#src/briefing/contracts/briefing-written.ts';

export type SummaryFailureReason =
  'ceiling' | 'refused' | 'unreadable' | 'incomplete' | 'provider';

const reasonMessages = {
  ceiling: 'The model used up the output token ceiling before it finished.',
  refused: 'The model declined to summarise the message.',
  unreadable: 'The model’s answer was not a usable summary.',
  incomplete: 'The model stopped before it finished the summary.',
  provider: 'The model provider could not be reached or rejected the request.',
} satisfies Record<SummaryFailureReason, string>;

/** The summary failed. Whatever the provider had already billed is carried so the attempt is metered. */
export class SummaryWriteFailedError extends Error {
  override name = 'SummaryWriteFailedError';
  readonly reason: SummaryFailureReason;
  readonly model: string | null;
  readonly tokens: BriefingTokens;
  readonly costMicroUsd: number;

  constructor(props: {
    reason: SummaryFailureReason;
    model: string | null;
    tokens: BriefingTokens;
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
export class SummarySignInRequiredError extends Error {
  override name = 'SummarySignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read or change summary settings.');
  }
}

export class SummaryWorkflowsNotRegisteredError extends Error {
  override name = 'SummaryWorkflowsNotRegisteredError';

  constructor() {
    super('Register the session summary workflows before using them');
  }
}

export class SummaryRetentionNotRegisteredError extends Error {
  override name = 'SummaryRetentionNotRegisteredError';

  constructor() {
    super('Register the summary spend retention workflow before using it');
  }
}

export class SummaryRunOutsideWorkflowError extends Error {
  override name = 'SummaryRunOutsideWorkflowError';

  constructor() {
    super('A session summary has to be written inside its workflow');
  }
}
