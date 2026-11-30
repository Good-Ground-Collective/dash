/** Fastify answers with `statusCode` and `code`. */
export class PushSignInRequiredError extends Error {
  override name = 'PushSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to manage push notifications.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class PushNotConfiguredError extends Error {
  override name = 'PushNotConfiguredError';
  readonly statusCode = 409;
  readonly code = 'PUSH_NOT_CONFIGURED';

  constructor() {
    super(
      'Push notifications are off on this Dash. Set WEB_PUSH_VAPID_PUBLIC_KEY, WEB_PUSH_VAPID_PRIVATE_KEY and WEB_PUSH_SUBJECT to turn them on.',
    );
  }
}

/** A push service refused or could not take a notification for a reason other than the subscription being gone. */
export class PushDeliveryFailedError extends Error {
  override name = 'PushDeliveryFailedError';
  readonly pushStatusCode: number | null;

  constructor(props: { pushStatusCode: number | null; cause: unknown }) {
    super(
      props.pushStatusCode === null
        ? 'The push service could not be reached'
        : `The push service answered ${props.pushStatusCode}`,
      { cause: props.cause },
    );
    this.pushStatusCode = props.pushStatusCode;
  }
}

export class PushDeliveryNotRegisteredError extends Error {
  override name = 'PushDeliveryNotRegisteredError';

  constructor() {
    super('Register the push delivery workflows before using them');
  }
}
