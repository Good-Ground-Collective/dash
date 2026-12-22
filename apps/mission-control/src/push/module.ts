import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AuthModule } from '#src/auth/module.ts';
import type { DeviceAuthentication } from '#src/auth/exposures/device-authentication/device-authentication.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { ApnsRoutes } from '#src/push/exposures/apns-routes/apns-routes.ts';
import { PushRoutes } from '#src/push/exposures/push-routes/push-routes.ts';
import type { WebPushSettings } from '#src/platform/definitions/config/web-push-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  type ApnsRegistrationRepository,
  DrizzleApnsRegistrationRepository,
} from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';
import {
  DrizzlePushSubscriptionRepository,
  type PushSubscriptionRepository,
} from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';
import {
  LiveNeedsYouPushBridge,
  type NeedsYouPushBridge,
} from '#src/push/services/needs-you-push-bridge/needs-you-push-bridge.ts';
import {
  DbosPushDeliveryWorkflows,
  type PushDeliveryWorkflows,
} from '#src/push/services/push-delivery-workflows/push-delivery-workflows.ts';
import type { PushSender } from '#src/push/services/push-sender/push-sender.ts';
import { WebPushSender } from '#src/push/services/push-sender/web-push-sender.ts';

const pushModulePropsSchema = z.object({
  subscriptions: z.custom<PushSubscriptionRepository>(),
  apnsRegistrations: z.custom<ApnsRegistrationRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  devices: z.custom<DeviceAuthentication>(),
  webOrigin: z.url(),
  webPush: z
    .object({ publicKey: z.string(), sender: z.custom<PushSender>() })
    .nullable()
    .describe(
      'The VAPID public key browsers subscribe with and the sender that signs with its private half. Null turns push off.',
    ),
});

/**
 * Browser push notifications: each browser's subscription (`/api/push/*` for signed-in
 * people), each phone's APNs registration (`/api/push/apns` for a device token) and a durable push to every subscribed browser of the person a Needs you item is
 * opened for. With no `webPush` the browser routes answer 409 and nothing is sent; the APNs routes do not depend on it.
 */
export class PushModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly delivery: PushDeliveryWorkflows | null;
  private readonly bridge: NeedsYouPushBridge | null;

  constructor(input: z.input<typeof pushModulePropsSchema>) {
    const props = pushModulePropsSchema.parse(input);
    this.delivery =
      props.webPush === null
        ? null
        : new DbosPushDeliveryWorkflows({
            subscriptions: props.subscriptions,
            sender: props.webPush.sender,
          });
    this.bridge =
      this.delivery === null
        ? null
        : new LiveNeedsYouPushBridge({
            liveEvents: props.liveEvents,
            workflows: this.delivery,
            webOrigin: props.webOrigin,
          });

    const routes = new PushRoutes({
      subscriptions: props.subscriptions,
      publicKey: props.webPush?.publicKey ?? null,
      identity: props.identity,
    });
    const apnsRoutes = new ApnsRoutes({
      registrations: props.apnsRegistrations,
      devices: props.devices,
    });
    this.plugin = async (app) => {
      routes.register(app);
      apnsRoutes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.delivery?.activate();
    this.bridge?.release();
  }

  registerWorkflows(): void {
    this.delivery?.registerWorkflows();
    this.bridge?.start();
  }

  /** Wires the module from what the composition root already holds, signing pushes with `webPush` when it is set. */
  static on(props: {
    database: Database;
    liveEvents: LiveEvents;
    auth: Pick<AuthModule, 'identity' | 'deviceAuthentication'>;
    webOrigin: string;
    webPush: WebPushSettings | null;
  }): PushModule {
    const { webPush } = props;
    return new PushModule({
      subscriptions: new DrizzlePushSubscriptionRepository({
        database: props.database,
      }),
      apnsRegistrations: new DrizzleApnsRegistrationRepository({
        database: props.database,
      }),
      liveEvents: props.liveEvents,
      identity: props.auth.identity,
      devices: props.auth.deviceAuthentication,
      webOrigin: props.webOrigin,
      webPush:
        webPush === null
          ? null
          : {
              publicKey: webPush.publicKey,
              sender: new WebPushSender({ settings: webPush }),
            },
    });
  }
}
