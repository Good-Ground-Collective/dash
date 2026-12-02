/** GitHub answered a GraphQL query with errors instead of data. GitHub's messages never include the token. */
export class GithubGraphqlError extends Error {
  override name = 'GithubGraphqlError';
  readonly types: readonly string[];

  constructor(props: {
    messages: readonly string[];
    /** GitHub's `type` of each error that has one, such as `FORBIDDEN`. */
    types?: readonly string[];
  }) {
    super(
      `GitHub rejected the GraphQL query: ${props.messages.join('; ') || 'no data returned'}`,
    );
    this.types = props.types ?? [];
  }
}

/** GitHub says the hourly budget of the token in use, an installation's or a person's, is spent, and gives the time it is full again. */
export class GithubRateLimitedError extends Error {
  override name = 'GithubRateLimitedError';
  readonly resetAt: Date;

  constructor(props: { resetAt: Date; cause?: unknown }) {
    super(
      `GitHub’s rate limit for this token is used up until ${props.resetAt.toISOString()}`,
      { cause: props.cause },
    );
    this.resetAt = props.resetAt;
  }
}

/** GitHub refused to exchange or refresh a user token. `code` is GitHub's own, such as `bad_verification_code`. */
export class GithubOAuthError extends Error {
  override name = 'GithubOAuthError';
  readonly code: string;

  constructor(props: { code: string; description: string | undefined }) {
    super(
      `GitHub refused the user token request (${props.code})${props.description === undefined ? '' : `: ${props.description}`}`,
    );
    this.code = props.code;
  }
}
