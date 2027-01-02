import assert from 'node:assert/strict';

import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';

/** Everything an error holds, so a test can show a refusal says no more than any other. */
export class Refusal {
  /** What a refusal with nothing to tell holds. */
  static unexplained() {
    return Refusal.everythingIn(new SignInRefusedError());
  }

  /** What `action` throws, or null when it throws nothing. */
  static of(action: () => void) {
    try {
      action();
    } catch (error) {
      assert(error instanceof Error);
      return Refusal.everythingIn(error);
    }
    return null;
  }

  /** The class, message, cause and own properties of an error, with its stack cut to the lines above the frames. */
  private static everythingIn(error: Error) {
    return {
      type: error.constructor,
      message: error.message,
      cause: error.cause,
      propertyNames: Object.getOwnPropertyNames(error).toSorted(),
      enumerableProperties: Object.entries(error),
      heading: error.stack?.split('\n    at ')[0],
    };
  }
}
