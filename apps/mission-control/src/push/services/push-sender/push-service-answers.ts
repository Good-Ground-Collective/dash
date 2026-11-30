import { WebPushError } from 'web-push';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import type { PushOutcome } from '#src/push/services/push-sender/push-sender.ts';

/** Reads what a push service answered when it refused a notification. */
export class PushServiceAnswers {
  /**
   * `gone` for 404 and 410, which push services use for a subscription that was unsubscribed or
   * expired; `refused` for any other 4xx but 408 and 429, which a retry cannot change; a failure to
   * try again for 408, 429, a 5xx or no answer at all.
   */
  static ofFailure(
    cause: Error,
  ): Extract<PushOutcome, 'gone' | 'refused'> | PushDeliveryFailedError {
    const pushStatusCode =
      cause instanceof WebPushError ? cause.statusCode : null;
    if (pushStatusCode === 404 || pushStatusCode === 410) {
      return 'gone';
    }
    if (
      pushStatusCode !== null &&
      pushStatusCode >= 400 &&
      pushStatusCode < 500 &&
      pushStatusCode !== 408 &&
      pushStatusCode !== 429
    ) {
      return 'refused';
    }
    return new PushDeliveryFailedError({ pushStatusCode, cause });
  }
}
