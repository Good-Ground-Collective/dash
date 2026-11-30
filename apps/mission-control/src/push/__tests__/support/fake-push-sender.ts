import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { PushDeliveryFailedError } from '#src/push/errors.ts';
import type {
  PushOutcome,
  PushSender,
} from '#src/push/services/push-sender/push-sender.ts';

/** A push that reached the fake push service. */
export interface SentPush {
  endpoint: string;
  notification: PushNotification;
}

/**
 * A push service the test scripts: every endpoint takes the notification unless the test made
 * it answer `gone` (404 or 410) or fail (a 503).
 */
export class FakePushSender implements PushSender {
  readonly sent: SentPush[] = [];
  readonly attempts: string[] = [];
  private readonly goneEndpoints = new Set<string>();
  private readonly failingEndpoints = new Set<string>();

  async send(props: {
    target: { endpoint: string };
    notification: PushNotification;
  }): Promise<PushOutcome> {
    const { endpoint } = props.target;
    this.attempts.push(endpoint);
    if (this.goneEndpoints.has(endpoint)) {
      return 'gone';
    }
    if (this.failingEndpoints.has(endpoint)) {
      throw new PushDeliveryFailedError({
        pushStatusCode: 503,
        cause: new Error('Service Unavailable'),
      });
    }
    this.sent.push({ endpoint, notification: props.notification });
    return 'delivered';
  }

  answerGone(endpoint: string): void {
    this.goneEndpoints.add(endpoint);
  }

  answerFailure(endpoint: string): void {
    this.failingEndpoints.add(endpoint);
  }

  reset(): void {
    this.sent.length = 0;
    this.attempts.length = 0;
    this.goneEndpoints.clear();
    this.failingEndpoints.clear();
  }

  endpointsPushed(): string[] {
    return this.sent.map(({ endpoint }) => endpoint);
  }
}
