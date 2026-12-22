import { ApnsError, Notification } from 'apns2';

/** Builds the real errors APNs raises when it refuses a notification. */
export class RefusedApnsErrors {
  static with(statusCode: number, reason: string): ApnsError {
    return new ApnsError({
      statusCode,
      notification: new Notification('a'.repeat(64)),
      response: { reason, timestamp: Date.now() },
    });
  }
}
