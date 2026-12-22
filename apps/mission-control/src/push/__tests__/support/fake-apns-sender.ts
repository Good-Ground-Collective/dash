import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { PushDeliveryFailedError } from '#src/push/errors.ts';
import type { ApnsSender } from '#src/push/services/push-sender/apns-sender.ts';
import type { PushOutcome } from '#src/push/services/push-sender/push-sender.ts';

/** A push that reached the fake APNs. */
export interface SentApnsPush {
  apnsToken: string;
  notification: PushNotification;
}

/**
 * APNs as the test scripts it: every token takes the notification unless the test made it answer
 * `gone` (410), refuse it (a 400 for the topic) or fail (a 503).
 */
export class FakeApnsSender implements ApnsSender {
  readonly sent: SentApnsPush[] = [];
  readonly attempts: string[] = [];
  private readonly goneTokens = new Set<string>();
  private readonly failingTokens = new Set<string>();
  private readonly refusingTokens = new Set<string>();

  async send(props: {
    registration: { apnsToken: string };
    notification: PushNotification;
  }): Promise<PushOutcome> {
    const { apnsToken } = props.registration;
    this.attempts.push(apnsToken);

    if (this.goneTokens.has(apnsToken)) {
      return 'gone';
    }
    if (this.refusingTokens.has(apnsToken)) {
      return 'refused';
    }

    if (this.failingTokens.has(apnsToken)) {
      throw new PushDeliveryFailedError({
        pushStatusCode: 503,
        cause: new Error('Service Unavailable'),
      });
    }

    this.sent.push({ apnsToken, notification: props.notification });
    return 'delivered';
  }

  answerGone(apnsToken: string): void {
    this.goneTokens.add(apnsToken);
  }

  answerRefused(apnsToken: string): void {
    this.refusingTokens.add(apnsToken);
  }

  answerFailure(apnsToken: string): void {
    this.failingTokens.add(apnsToken);
  }

  reset(): void {
    this.sent.length = 0;
    this.attempts.length = 0;
    this.goneTokens.clear();
    this.failingTokens.clear();
    this.refusingTokens.clear();
  }

  tokensPushed(): string[] {
    return this.sent.map(({ apnsToken }) => apnsToken);
  }
}
