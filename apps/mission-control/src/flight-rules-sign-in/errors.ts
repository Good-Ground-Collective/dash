/**
 * A state, ticket or login was not accepted. Every refusal is this one class, with the same
 * message, `statusCode` and `code`, and no cause or detail. Fastify answers with `statusCode`
 * and `code`.
 */
export class SignInRefusedError extends Error {
  override name = 'SignInRefusedError';
  readonly statusCode = 400;
  readonly code = 'SIGN_IN_REFUSED';

  constructor() {
    super('This sign-in was refused.');
  }
}

/** A limit of the sign-in service is reached. The call was not counted. */
export class SignInThrottledError extends Error {
  override name = 'SignInThrottledError';
  readonly statusCode = 429;
  readonly code = 'SIGN_IN_RATE_LIMITED';
  readonly retryAfterSeconds: number;

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `Too many sign-ins. Try again in ${String(props.retryAfterSeconds)} seconds.`,
    );
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}

/**
 * Atlassian gave no login, for a reason other than refusing the code. It keeps only the
 * failure's class name and status, which are safe to log.
 */
export class AtlassianUnavailableError extends Error {
  override name = 'AtlassianUnavailableError';
  readonly statusCode = 502;
  readonly code = 'ATLASSIAN_UNAVAILABLE';
  readonly failure: { errorName: string; status: number | undefined };

  constructor(props: { failure: Error & { status?: number } }) {
    super('Atlassian is unavailable. Start the sign-in again.');
    this.failure = {
      errorName: props.failure.name,
      status: props.failure.status,
    };
  }
}
