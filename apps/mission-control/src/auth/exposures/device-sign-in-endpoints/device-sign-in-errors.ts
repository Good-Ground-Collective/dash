import { APIError } from 'better-auth/api';

/** A second mint on a sign-in that already became a device token. */
export class SessionAlreadySpentError extends APIError {
  override name = 'SessionAlreadySpentError';

  constructor() {
    super('UNAUTHORIZED', {
      code: 'SESSION_ALREADY_SPENT',
      message: 'This sign-in was already swapped for a device token.',
    });
  }
}
