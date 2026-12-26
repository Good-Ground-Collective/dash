import { APIError } from 'better-auth/api';

/** Raised inside Better Auth, so it answers 403 rather than 500. */
export class ServicePrincipalForbiddenError extends APIError {
  override name = 'ServicePrincipalForbiddenError';

  constructor(props: { action: string }) {
    super('FORBIDDEN', {
      code: 'SERVICE_PRINCIPAL_FORBIDDEN',
      message: `Only a person can ${props.action}. Service principals authenticate with API keys.`,
    });
  }
}

export class ServicePrincipalOwnerError extends Error {
  override name = 'ServicePrincipalOwnerError';

  constructor(props: { ownerUserId: string }) {
    super(
      `Principal ${props.ownerUserId} can't own a service principal: it doesn't exist or isn't a person`,
    );
  }
}

export class ServicePrincipalNotStoredError extends Error {
  override name = 'ServicePrincipalNotStoredError';

  constructor() {
    super('Insert into user or service_profile returned no row');
  }
}

export class DeviceTokenNotStoredError extends Error {
  override name = 'DeviceTokenNotStoredError';

  constructor() {
    super('Insert into device_token returned no row');
  }
}

/** Sign-out by device token with no device token to go on. */
export class DeviceTokenMissingError extends APIError {
  override name = 'DeviceTokenMissingError';

  constructor() {
    super('UNAUTHORIZED', {
      code: 'DEVICE_TOKEN_MISSING',
      message:
        'Send the device token as `Authorization: Bearer dash_device_…`.',
    });
  }
}

export class DeviceTokenRejectedError extends APIError {
  override name = 'DeviceTokenRejectedError';

  constructor() {
    super('UNAUTHORIZED', {
      code: 'DEVICE_TOKEN_REJECTED',
      message: 'This device token is not valid. It may already be signed out.',
    });
  }
}

export class DeviceNotFoundError extends APIError {
  override name = 'DeviceNotFoundError';

  constructor() {
    super('NOT_FOUND', {
      code: 'DEVICE_NOT_FOUND',
      message: 'You have no device with that id.',
    });
  }
}

export class SetupClosedError extends APIError {
  override name = 'SetupClosedError';

  constructor() {
    super('FORBIDDEN', {
      code: 'SETUP_CLOSED',
      message:
        'Setup is closed: someone has already signed up. Ask them to add you.',
    });
  }
}

export class SetupTokenRejectedError extends APIError {
  override name = 'SetupTokenRejectedError';

  constructor() {
    super('UNAUTHORIZED', {
      code: 'SETUP_TOKEN_REJECTED',
      message:
        'That setup token is not the current one. Use the latest token Mission Control logged at boot.',
    });
  }
}

/** Answers every caller once setup's shared budget is spent, whatever address they claim. */
export class SetupRateLimitedError extends APIError {
  override name = 'SetupRateLimitedError';

  constructor(props: { retryAfterSeconds: number }) {
    super(
      'TOO_MANY_REQUESTS',
      {
        code: 'SETUP_RATE_LIMITED',
        message: `Too many setup attempts. Try again in ${props.retryAfterSeconds} seconds.`,
      },
      { 'retry-after': String(props.retryAfterSeconds) },
    );
  }
}

export class PasskeyEnrolmentRejectedError extends APIError {
  override name = 'PasskeyEnrolmentRejectedError';

  constructor(props: { reason: string }) {
    super('UNAUTHORIZED', {
      code: 'PASSKEY_ENROLMENT_REJECTED',
      message: `Can't enrol this passkey: ${props.reason}`,
    });
  }
}

export class LastPasskeyError extends APIError {
  override name = 'LastPasskeyError';

  constructor() {
    super('CONFLICT', {
      code: 'LAST_PASSKEY',
      message:
        "This is your only passkey. Add another before removing it, or you can't sign in.",
    });
  }
}

export class SessionNotFreshError extends APIError {
  override name = 'SessionNotFreshError';
  /** Where a Fastify route reads the code, as Better Auth reads it from the body. */
  readonly code = 'SESSION_NOT_FRESH';

  constructor(props: { freshMinutes: number }) {
    super('FORBIDDEN', {
      code: 'SESSION_NOT_FRESH',
      message: `Sign in with a passkey again: this change needs a sign-in from the last ${props.freshMinutes} minutes.`,
    });
  }
}

/** The same answer for an unknown email, a wrong code and a used one, so it never says whether an account exists. */
export class RecoveryRejectedError extends APIError {
  override name = 'RecoveryRejectedError';

  constructor() {
    super('UNAUTHORIZED', {
      code: 'RECOVERY_REJECTED',
      message:
        "That email and recovery code don't match an unused code. Check both, or use another code.",
    });
  }
}

export class RecoveryRateLimitedError extends APIError {
  override name = 'RecoveryRateLimitedError';

  constructor(props: { retryAfterSeconds: number }) {
    super(
      'TOO_MANY_REQUESTS',
      {
        code: 'RECOVERY_RATE_LIMITED',
        message: `Too many recovery attempts. Try again in ${Math.ceil(props.retryAfterSeconds / 60)} minutes.`,
      },
      { 'retry-after': String(props.retryAfterSeconds) },
    );
  }
}

export class RecoveryCodeSetNotPendingError extends APIError {
  override name = 'RecoveryCodeSetNotPendingError';

  constructor() {
    super('CONFLICT', {
      code: 'RECOVERY_CODE_SET_NOT_PENDING',
      message:
        'Those codes are no longer waiting to be confirmed. Generate a new set.',
    });
  }
}

/** For the break-glass command, which runs on the host and may say who exists. */
export class RecoveryPersonNotFoundError extends Error {
  override name = 'RecoveryPersonNotFoundError';

  constructor(props: { email: string }) {
    super(`Nobody who signs in with a passkey has the email ${props.email}.`);
  }
}

export class ServiceAccountNotFoundError extends APIError {
  override name = 'ServiceAccountNotFoundError';

  constructor() {
    super('NOT_FOUND', {
      code: 'SERVICE_ACCOUNT_NOT_FOUND',
      message: 'This workspace has no service account with that id.',
    });
  }
}

/** Only a bench becoming a service has data that carries over, so every other kind change is refused. */
export class ServiceAccountKindChangeError extends APIError {
  override name = 'ServiceAccountKindChangeError';

  constructor(props: { from: string; to: string }) {
    super('BAD_REQUEST', {
      code: 'SERVICE_ACCOUNT_KIND_CHANGE_REFUSED',
      message: `${ServiceAccountKindChangeError.withArticle(props.from)} account can't become ${ServiceAccountKindChangeError.withArticle(props.to).toLowerCase()} account. Only a bench can become a service. Create a new account instead.`,
    });
  }

  private static withArticle(kind: string): string {
    return `${/^[aeiou]/iu.test(kind) ? 'An' : 'A'} ${kind}`;
  }
}

/** Converting a bench to a service drops its heartbeat and telemetry scopes, so the conversion needs another scope to leave the account usable. */
export class ServiceAccountScopesRequiredError extends APIError {
  override name = 'ServiceAccountScopesRequiredError';

  constructor() {
    super('BAD_REQUEST', {
      code: 'SERVICE_ACCOUNT_SCOPES_REQUIRED',
      message:
        'Turning a bench into a service drops heartbeat:write and telemetry:write. Choose at least one other scope.',
    });
  }
}

export class ServiceAccountTakenError extends APIError {
  override name = 'ServiceAccountTakenError';

  constructor(props: { identifier: string }) {
    super('CONFLICT', {
      code: 'SERVICE_ACCOUNT_TAKEN',
      message: `A service account for “${props.identifier}” already exists. Issue it a new key instead.`,
    });
  }
}

export class ApiKeyNotFoundError extends APIError {
  override name = 'ApiKeyNotFoundError';

  constructor() {
    super('NOT_FOUND', {
      code: 'API_KEY_NOT_FOUND',
      message: 'No service account in this workspace has a key with that id.',
    });
  }
}

/** The api-key plugin's own endpoints would let a person mint keys for themselves, so Dash answers them as if they didn't exist. */
export class ApiKeyEndpointClosedError extends APIError {
  override name = 'ApiKeyEndpointClosedError';

  constructor() {
    super('NOT_FOUND', {
      code: 'NOT_FOUND',
      message: 'Manage keys under /service-accounts.',
    });
  }
}

export class ApiKeyNotIssuedError extends Error {
  override name = 'ApiKeyNotIssuedError';

  constructor() {
    super('The api-key plugin returned no key');
  }
}

/** Issuing an account's first key failed, and so did removing the account again. `cause` is the issuance failure; `cleanup` is why the keyless account is still there. */
export class ServiceAccountNotCreatedError extends Error {
  override name = 'ServiceAccountNotCreatedError';
  readonly cleanup: unknown;

  constructor(props: { cause: unknown; cleanup: unknown }) {
    super('The first key was not issued and the account could not be removed', {
      cause: props.cause,
    });
    this.cleanup = props.cleanup;
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ApiKeyMissingError extends Error {
  override name = 'ApiKeyMissingError';
  readonly statusCode = 401;
  readonly code = 'API_KEY_MISSING';

  constructor() {
    super(
      'Send a service account key as `Authorization: Bearer dash_…` or `x-api-key`.',
    );
  }
}

export class ApiKeyRejectedError extends Error {
  override name = 'ApiKeyRejectedError';
  readonly statusCode = 401;
  readonly code = 'API_KEY_REJECTED';

  constructor() {
    super('That API key is unknown, revoked or expired.');
  }
}

export class ApiKeyScopeError extends Error {
  override name = 'ApiKeyScopeError';
  readonly statusCode = 403;
  readonly code = 'API_KEY_SCOPE_MISSING';

  constructor(props: { scope: string }) {
    super(`This key lacks the \`${props.scope}\` scope.`);
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ServiceCallerRefusedError extends Error {
  override name = 'ServiceCallerRefusedError';
  readonly statusCode = 403;
  readonly code = 'SERVICE_ACCOUNT_REFUSED';

  constructor() {
    super(
      'This key belongs to a service account, which has no bench or agent identity. Use a bench or agent key here.',
    );
  }
}

export class AgentCallerMissingError extends Error {
  override name = 'AgentCallerMissingError';

  constructor() {
    super(
      'No agent caller on this request. Add the route’s `onRequest` hook from `authentication.require`.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class TimeZoneSignInRequiredError extends Error {
  override name = 'TimeZoneSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to save your time zone.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class TimeZoneRejectedError extends Error {
  override name = 'TimeZoneRejectedError';
  readonly statusCode = 400;
  readonly code = 'TIME_ZONE_REJECTED';

  constructor() {
    super(
      'Send `{ "timeZone": … }` with an IANA time zone name, such as America/New_York.',
    );
  }
}
