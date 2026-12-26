import { z } from 'zod';

import type { VerifiedDevice } from '#src/auth/contracts/device-token.ts';
import { RegistryDeviceAuthentication } from '#src/auth/exposures/device-authentication/device-authentication.ts';
import {
  deviceBearerPattern,
  type PrincipalSession,
} from '#src/auth/services/identity/identity.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  adaId,
  fixedNow,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { FakeApnsSender } from '#src/push/__tests__/support/fake-apns-sender.ts';
import { FakePushSender } from '#src/push/__tests__/support/fake-push-sender.ts';
import { InMemoryApnsRegistrations } from '#src/push/__tests__/support/in-memory-apns-registrations.ts';
import { InMemoryPushSubscriptions } from '#src/push/__tests__/support/in-memory-push-subscriptions.ts';
import {
  adaPhoneId,
  gracePhoneId,
} from '#src/push/__tests__/support/push-ids.ts';
import { PushModule } from '#src/push/module.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

const pushHarnessPropsSchema = z.object({
  configured: z.boolean().default(true),
  apns: z.boolean().default(false),
  stampsOrigin: z.boolean().default(true),
});

export const harnessPublicKey = 'B'.repeat(87);

const harnessDevices: ReadonlyMap<string, VerifiedDevice> = new Map([
  [
    `dash_device_${adaPhoneId}`,
    { deviceId: adaPhoneId, personId: adaId, workspaceId: null },
  ],
  [
    `dash_device_${gracePhoneId}`,
    { deviceId: gracePhoneId, personId: graceId, workspaceId: null },
  ],
]);

/** The push module over in-memory subscriptions. A `session=<user id>` cookie signs that person in, and `Bearer dash_device_<phone id>` signs in Ada's or Grace's phone. Requests get a trusted `Origin` unless `stampsOrigin` is false, as a native app sends none. */
export class PushHarness {
  readonly subscriptions = new InMemoryPushSubscriptions();
  readonly apnsRegistrations = new InMemoryApnsRegistrations();
  readonly sender = new FakePushSender();
  readonly apnsSender = new FakeApnsSender();
  readonly module: PushModule;
  private readonly stampsOrigin: boolean;
  private app: ZodFastifyInstance | undefined;

  constructor(input: z.input<typeof pushHarnessPropsSchema> = {}) {
    const props = pushHarnessPropsSchema.parse(input);
    this.stampsOrigin = props.stampsOrigin;
    this.module = new PushModule({
      subscriptions: this.subscriptions,
      apnsRegistrations: this.apnsRegistrations,
      liveEvents: new InProcessLiveEvents(),
      workspaces: new InMemoryWorkspaces(),
      webOrigin: 'https://dash.example.com',
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: 'user',
                expiresAt: fixedNow,
                workspaceId: null,
              };
        },
      },
      devices: new RegistryDeviceAuthentication({
        registry: {
          verify: async ({ token }): Promise<VerifiedDevice | null> =>
            harnessDevices.get(token) ?? null,
        },
      }),
      webPush: props.configured
        ? { publicKey: harnessPublicKey, sender: this.sender }
        : null,
      apns: props.apns ? { sender: this.apnsSender } : null,
    });
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: this.stampsOrigin
        ? [BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN), this.module]
        : [this.module],
      carriesNativeCredential: (authorization) =>
        deviceBearerPattern.test(authorization),
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  static bearer(phoneId: string) {
    return { authorization: `Bearer dash_device_${phoneId}` };
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }
}
