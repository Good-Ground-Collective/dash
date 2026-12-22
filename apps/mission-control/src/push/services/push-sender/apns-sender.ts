import {
  ApnsClient,
  Host,
  Notification,
  type NotificationOptions,
  PushType,
  SilentNotification,
} from 'apns2';
import { z } from 'zod';

import type { ApnsSettings } from '#src/platform/definitions/config/apns-environment.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { notificationTimeToLiveSeconds } from '#src/push/definitions/push-limits/push-limits.ts';
import { ApnsPayload } from '#src/push/services/push-sender/apns-payload.ts';
import { ApnsAnswers } from '#src/push/services/push-sender/apns-answers.ts';
import type { PushOutcome } from '#src/push/services/push-sender/push-sender.ts';

/** Which APNs host a device token belongs to: Xcode debug builds get `sandbox` tokens, TestFlight and App Store builds get `production` ones. */
export type ApnsEnvironmentName = 'sandbox' | 'production';

/** Hands a notification to Apple's Push Notification service, which delivers to one iPhone app install. */
export interface ApnsSender {
  /** Throws `PushDeliveryFailedError` when APNs refuses for a reason a retry may fix: no answer, an expired signing token, a 429 or a 5xx. */
  send(props: {
    registration: { apnsToken: string; environment: ApnsEnvironmentName };
    notification: PushNotification;
  }): Promise<PushOutcome>;
  /** Asks the app to remove the delivered notifications with these collapse ids, with a silent background push that APNs never stores. Answers and throws as `send` does. */
  clear(props: {
    registration: { apnsToken: string; environment: ApnsEnvironmentName };
    collapseIds: string[];
  }): Promise<PushOutcome>;
}

const apnsSenderPropsSchema = z.object({
  clients: z.object({
    sandbox: z.custom<Pick<ApnsClient, 'send'>>(),
    production: z.custom<Pick<ApnsClient, 'send'>>(),
  }),
  bundleId: z.string().min(1),
});

const requestTimeoutMilliseconds = 10_000;

/**
 * Sends notifications through one APNs client per host, signed with this Dash's key. A token sent
 * to the other environment's host is answered `BadDeviceToken`, which would wrongly read as the
 * device being gone, so each registration is sent to the host its token came from.
 */
export class ClientApnsSender implements ApnsSender {
  private readonly clients: z.output<typeof apnsSenderPropsSchema>['clients'];
  private readonly bundleId: string;

  constructor(props: z.input<typeof apnsSenderPropsSchema>) {
    const validProps = apnsSenderPropsSchema.parse(props);
    this.clients = validProps.clients;
    this.bundleId = validProps.bundleId;
  }

  async send(props: Parameters<ApnsSender['send']>[0]): Promise<PushOutcome> {
    const { registration, notification } = props;
    const fitted = ApnsPayload.fit(notification);
    const expiresAt = fitted.expiresAt ? Date.parse(fitted.expiresAt) : null;
    const expiration =
      expiresAt === null || Number.isNaN(expiresAt)
        ? Math.floor(Date.now() / 1000) + notificationTimeToLiveSeconds
        : Math.floor(expiresAt / 1000);

    const options: NotificationOptions = {
      ...ApnsPayload.optionsOf(fitted),
      type: PushType.alert,
      topic: this.bundleId,
      expiration,
    };
    if (fitted.collapseId !== undefined) {
      options.collapseId = fitted.collapseId;
    }

    return this.deliver({
      environment: registration.environment,
      notification: new Notification(registration.apnsToken, options),
    });
  }

  async clear(props: Parameters<ApnsSender['clear']>[0]): Promise<PushOutcome> {
    const { registration, collapseIds } = props;
    return this.deliver({
      environment: registration.environment,
      notification: new SilentNotification(registration.apnsToken, {
        topic: this.bundleId,
        expiration: 0,
        data: { clear: collapseIds },
      }),
    });
  }

  private async deliver(props: {
    environment: ApnsEnvironmentName;
    notification: Notification;
  }): Promise<PushOutcome> {
    try {
      await this.clients[props.environment].send(props.notification);
      return 'delivered';
    } catch (cause) {
      const answer = ApnsAnswers.ofFailure(
        cause instanceof Error ? cause : new Error(String(cause)),
      );
      if (answer === 'gone' || answer === 'refused') {
        return answer;
      }
      throw answer;
    }
  }

  /** Builds the sandbox and production clients from the configured key. */
  static fromSettings(settings: ApnsSettings): ClientApnsSender {
    const connection = {
      team: settings.teamId,
      keyId: settings.keyId,
      signingKey: settings.privateKey,
      defaultTopic: settings.bundleId,
      requestTimeout: requestTimeoutMilliseconds,
    };
    return new ClientApnsSender({
      clients: {
        sandbox: new ApnsClient({ ...connection, host: Host.development }),
        production: new ApnsClient({ ...connection, host: Host.production }),
      },
      bundleId: settings.bundleId,
    });
  }
}
