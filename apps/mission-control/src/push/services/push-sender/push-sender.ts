import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import type { WebPushTarget } from '#src/push/contracts/push-subscription.ts';

/**
 * `gone` means the push service no longer knows the subscription, so it will never work again.
 * `refused` means the push service rejected this notification or sender for good (a 4xx that a
 * retry cannot change), while the subscription may still be fine.
 */
export type PushOutcome = 'delivered' | 'gone' | 'refused';

/** Hands a notification to the push service that delivers to one browser. */
export interface PushSender {
  /** Throws `PushDeliveryFailedError` when the push service refuses for a reason a retry may fix: no answer, a 408, a 429 or a 5xx. */
  send(props: {
    target: Pick<WebPushTarget, 'endpoint' | 'p256dh' | 'auth'>;
    notification: PushNotification;
  }): Promise<PushOutcome>;
}
