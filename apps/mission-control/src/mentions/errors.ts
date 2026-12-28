import type { OpenAiTokens } from '#src/spend/contracts/openai-spend.ts';
import type { MentionCallFailure } from '#src/mentions/contracts/mention-judgment.ts';

/** The mention workflows were used before `registerWorkflows` ran. */
export class MentionsNotRegisteredError extends Error {
  override name = 'MentionsNotRegisteredError';

  constructor() {
    super('Mention workflows are not registered yet.');
  }
}

/** A connection's stored token no longer opens, as after its token secret changed. Its owner adds the connection again. */
export class MentionCredentialsUnreadableError extends Error {
  override name = 'MentionCredentialsUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} holds credentials that no longer open`,
    );
  }
}

const failureMessages = {
  refused: 'The model declined to judge the mention.',
  unreadable: 'The model’s answer was not a usable judgment.',
  provider: 'The model provider could not be reached or rejected the request.',
} satisfies Record<MentionCallFailure['reason'], string>;

/** Judging a mention failed. Whatever the provider had already billed is carried so the attempt is metered. */
export class MentionClassificationFailedError extends Error {
  override name = 'MentionClassificationFailedError';
  readonly reason: MentionCallFailure['reason'];
  readonly model: string | null;
  readonly tokens: OpenAiTokens;
  readonly costMicroUsd: number;

  constructor(props: MentionCallFailure & { cause?: unknown }) {
    super(failureMessages[props.reason], { cause: props.cause });
    this.reason = props.reason;
    this.model = props.model;
    this.tokens = props.tokens;
    this.costMicroUsd = props.costMicroUsd;
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MentionSignInRequiredError extends Error {
  override name = 'MentionSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to see or change what was filtered.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class MentionNotFoundError extends Error {
  override name = 'MentionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'MENTION_NOT_FOUND';

  constructor() {
    super('No mention of yours has that id.');
  }
}

export class MentionClassificationNotRegisteredError extends Error {
  override name = 'MentionClassificationNotRegisteredError';

  constructor() {
    super('Register the mention classification workflows before using them');
  }
}

export class MentionSpendRetentionNotRegisteredError extends Error {
  override name = 'MentionSpendRetentionNotRegisteredError';

  constructor() {
    super('Register the mention spend retention workflow before using it');
  }
}
