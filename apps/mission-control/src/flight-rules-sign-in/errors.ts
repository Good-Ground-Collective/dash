import type { SignInStep } from '#src/flight-rules-sign-in/contracts/sign-in-step.ts';

/**
 * A state, ticket or login was not accepted. Every such refusal is this one class, with the same
 * message, `statusCode` and `code`, and no cause or detail. Fastify answers with `statusCode`
 * and `code`. A renewal answers a login it does not accept with `SignInEndedError` instead.
 */
export class SignInRefusedError extends Error {
  override name = 'SignInRefusedError';
  readonly statusCode = 400;
  readonly code = 'SIGN_IN_REFUSED';

  constructor() {
    super('This sign-in was refused.');
  }
}

/**
 * A login can't be renewed: it was not accepted, or Atlassian refused its refresh token. The
 * person has to sign in again. It holds no cause or detail.
 */
export class SignInEndedError extends Error {
  override name = 'SignInEndedError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_AGAIN';

  constructor() {
    super('This login can’t be renewed. Sign in again.');
  }
}

/** A limit of the sign-in service is reached. The call was not counted. */
export class SignInThrottledError extends Error {
  override name = 'SignInThrottledError';
  readonly statusCode = 429;
  readonly code = 'SIGN_IN_RATE_LIMITED';
  readonly retryAfterSeconds: number;

  constructor(props: { step: SignInStep; retryAfterSeconds: number }) {
    const calls = props.step === 'renewal' ? 'renewals' : 'sign-ins';
    super(
      `Too many ${calls}. Try again in ${String(props.retryAfterSeconds)} seconds.`,
    );
    this.retryAfterSeconds = props.retryAfterSeconds;
  }
}

/**
 * Atlassian gave no login, for a reason other than refusing the code or the refresh token. It
 * keeps only the failure's class name and status, which are safe to log.
 */
export class AtlassianUnavailableError extends Error {
  override name = 'AtlassianUnavailableError';
  readonly statusCode = 502;
  readonly code = 'ATLASSIAN_UNAVAILABLE';
  readonly failure: { errorName: string; status: number | undefined };

  constructor(props: {
    step: SignInStep;
    failure: Error & { status?: number };
  }) {
    const advice =
      props.step === 'renewal'
        ? 'Try again later.'
        : 'Start the sign-in again.';
    super(`Atlassian is unavailable. ${advice}`);
    this.failure = {
      errorName: props.failure.name,
      status: props.failure.status,
    };
  }
}
