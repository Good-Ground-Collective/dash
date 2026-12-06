import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { FakePushSender } from '#src/push/__tests__/support/fake-push-sender.ts';
import { InMemoryPushSubscriptions } from '#src/push/__tests__/support/in-memory-push-subscriptions.ts';
import { PushModule } from '#src/push/module.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

export const harnessPublicKey = 'B'.repeat(87);

/** The push module over in-memory subscriptions. A `session=<user id>` cookie signs that person in. */
export class PushHarness {
  readonly subscriptions = new InMemoryPushSubscriptions();
  readonly sender = new FakePushSender();
  readonly module: PushModule;
  private app: ZodFastifyInstance | undefined;

  constructor(props: { configured?: boolean } = {}) {
    this.module = new PushModule({
      subscriptions: this.subscriptions,
      liveEvents: new InProcessLiveEvents(),
      webOrigin: 'https://dash.example.com',
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : { principalId: userId, kind: 'user', expiresAt: fixedNow };
        },
      },
      webPush:
        props.configured === false
          ? null
          : { publicKey: harnessPublicKey, sender: this.sender },
    });
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN), this.module],
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }
}
