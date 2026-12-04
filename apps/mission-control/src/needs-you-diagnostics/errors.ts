/** Fastify answers with `statusCode` and `code`. */
export class NeedsYouDiagnosticsSignInRequiredError extends Error {
  override name = 'NeedsYouDiagnosticsSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to see what Needs you considered.');
  }
}
