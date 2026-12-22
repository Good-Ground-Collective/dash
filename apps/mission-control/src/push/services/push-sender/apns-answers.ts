import { ApnsError, Errors } from 'apns2';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import type { PushOutcome } from '#src/push/services/push-sender/push-sender.ts';

const unregisteredReasons: readonly string[] = [
  Errors.unregistered,
  Errors.badDeviceToken,
];

/** Reads what APNs answered when it refused a notification. */
export class ApnsAnswers {
  /**
   * `gone` for a 410 or for the reasons `Unregistered` and `BadDeviceToken`, which APNs
   * uses for a device that no longer has the app; a failure to try again for
   * `ExpiredProviderToken` (the next send signs a fresh token), 429, a 5xx or no answer at all;
   * `refused` for any other 4xx, which a retry cannot change. That includes
   * `DeviceTokenNotForTopic`, which means the bundle ID (topic) is misconfigured, not that
   * the device is gone.
   */
  static ofFailure(
    cause: Error,
  ): Extract<PushOutcome, 'gone' | 'refused'> | PushDeliveryFailedError {
    const apnsError = cause instanceof ApnsError ? cause : null;
    const pushStatusCode = apnsError === null ? null : apnsError.statusCode;

    if (
      pushStatusCode === 410 ||
      (apnsError !== null && unregisteredReasons.includes(apnsError.reason))
    ) {
      return 'gone';
    }
    if (apnsError?.reason === Errors.expiredProviderToken) {
      return new PushDeliveryFailedError({ pushStatusCode, cause });
    }
    if (
      pushStatusCode !== null &&
      pushStatusCode >= 400 &&
      pushStatusCode < 500 &&
      pushStatusCode !== 429
    ) {
      return 'refused';
    }
    return new PushDeliveryFailedError({ pushStatusCode, cause });
  }
}
