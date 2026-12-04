/** Fastify answers with `statusCode` and `code`. */
export class PresenceSignInRequiredError extends Error {
  override name = 'PresenceSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read or change I’m away.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class PresenceOwnerNotFoundError extends Error {
  override name = 'PresenceOwnerNotFoundError';
  readonly statusCode = 403;
  readonly code = 'PRESENCE_OWNER_NOT_FOUND';

  constructor() {
    super('This key belongs to no person, so there is no I’m away to read.');
  }
}
