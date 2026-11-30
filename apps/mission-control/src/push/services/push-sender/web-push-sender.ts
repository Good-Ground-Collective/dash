import { sendNotification } from 'web-push';
import { z } from 'zod';

import type { WebPushSettings } from '#src/platform/definitions/config/web-push-environment.ts';
import { notificationTimeToLiveSeconds } from '#src/push/definitions/push-limits/push-limits.ts';
import { PushServiceAnswers } from '#src/push/services/push-sender/push-service-answers.ts';
import type {
  PushOutcome,
  PushSender,
} from '#src/push/services/push-sender/push-sender.ts';

const webPushSenderPropsSchema = z.object({
  settings: z.custom<WebPushSettings>(),
});

const requestTimeoutMilliseconds = 10_000;

/** Sends notifications to browsers over the Web Push protocol, signed with this Dash's VAPID keys. */
export class WebPushSender implements PushSender {
  private readonly settings: WebPushSettings;

  constructor(props: z.input<typeof webPushSenderPropsSchema>) {
    this.settings = webPushSenderPropsSchema.parse(props).settings;
  }

  async send(props: {
    target: { endpoint: string; p256dh: string; auth: string };
    notification: { title: string; body: string; url: string };
  }): Promise<PushOutcome> {
    const { target, notification } = props;
    try {
      await sendNotification(
        {
          endpoint: target.endpoint,
          keys: { p256dh: target.p256dh, auth: target.auth },
        },
        JSON.stringify(notification),
        {
          vapidDetails: {
            subject: this.settings.subject,
            publicKey: this.settings.publicKey,
            privateKey: this.settings.privateKey,
          },
          TTL: notificationTimeToLiveSeconds,
          urgency: 'high',
          timeout: requestTimeoutMilliseconds,
        },
      );
      return 'delivered';
    } catch (cause) {
      const answer = PushServiceAnswers.ofFailure(
        cause instanceof Error ? cause : new Error(String(cause)),
      );
      if (answer === 'gone' || answer === 'refused') {
        return answer;
      }
      throw answer;
    }
  }
}
