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
