/**
 * A state, ticket or login was not accepted. Every refusal is this one error, with no cause and
 * no detail, so neither the caller nor a log learns why. Fastify answers with `statusCode` and
 * `code`.
 */
export class SignInRefusedError extends Error {
  override name = 'SignInRefusedError';
  readonly statusCode = 400;
  readonly code = 'SIGN_IN_REFUSED';

  constructor() {
    super('This sign-in was refused.');
  }
}
