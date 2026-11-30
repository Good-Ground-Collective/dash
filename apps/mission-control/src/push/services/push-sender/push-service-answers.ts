import { WebPushError } from 'web-push';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import type { PushOutcome } from '#src/push/services/push-sender/push-sender.ts';

/** Reads what a push service answered when it refused a notification. */
export class PushServiceAnswers {
  /** `gone` for 404 and 410, which push services use for a subscription that was unsubscribed or expired; any other refusal, or no answer at all, as a failure to try again. */
  static ofFailure(
    cause: Error,
  ): Extract<PushOutcome, 'gone'> | PushDeliveryFailedError {
    const pushStatusCode =
      cause instanceof WebPushError ? cause.statusCode : null;
    if (pushStatusCode === 404 || pushStatusCode === 410) {
      return 'gone';
    }
    return new PushDeliveryFailedError({ pushStatusCode, cause });
  }
}
