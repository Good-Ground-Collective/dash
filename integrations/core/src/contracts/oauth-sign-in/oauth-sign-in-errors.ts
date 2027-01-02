/** The provider did not finish answering a sign-in request in time, so whether it acted on the request is unknown. */
export class SignInTimedOutError extends Error {
  override name = 'SignInTimedOutError';

  constructor(props: { provider: string }) {
    super(`${props.provider} sign-in did not answer in time`);
  }
}

/** A sign-in request failed without a complete answer, and not by running out of time. */
export class SignInUnreachableError extends Error {
  override name = 'SignInUnreachableError';

  constructor(props: { provider: string }) {
    super(`${props.provider} sign-in could not be reached`);
  }
}

/** The provider answered a sign-in request with neither a usable grant nor a refused login, such as a redirect, a server error or a refusal of the app's own credentials. */
export class SignInAnswerUnexpectedError extends Error {
  override name = 'SignInAnswerUnexpectedError';
  readonly status: number;

  constructor(props: { provider: string; status: number }) {
    super(
      `${props.provider} sign-in gave an unexpected answer with status ${String(props.status)}`,
    );
    this.status = props.status;
  }
}
