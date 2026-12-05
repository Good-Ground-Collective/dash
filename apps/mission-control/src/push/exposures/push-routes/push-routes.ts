import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  pushPublicKeySchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
} from '#src/push/contracts/push-subscription.ts';
import {
  PushNotConfiguredError,
  PushSignInRequiredError,
} from '#src/push/errors.ts';
import type { PushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const pushRoutesPropsSchema = z.object({
  subscriptions:
    z.custom<Pick<PushSubscriptionRepository, 'save' | 'deleteOwn'>>(),
  publicKey: z.string().nullable(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For a signed-in person: `GET /api/push/public-key` is the key a browser subscribes with,
 * `POST /api/push/subscriptions` stores the browser's subscription (sending it again changes
 * nothing), and `DELETE /api/push/subscriptions` removes it. All three answer 409 while push is
 * off on this Dash.
 */
export class PushRoutes {
  private readonly subscriptions: Pick<
    PushSubscriptionRepository,
    'save' | 'deleteOwn'
  >;
  private readonly publicKey: string | null;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof pushRoutesPropsSchema>) {
    const parsed = pushRoutesPropsSchema.parse(props);
    this.subscriptions = parsed.subscriptions;
    this.publicKey = parsed.publicKey;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/push/public-key',
      { schema: { response: { 200: pushPublicKeySchema } } },
      async (request) => {
        await this.signedIn(request);
        return { publicKey: this.publicKeyOrThrow() };
      },
    );

    app.post(
      '/api/push/subscriptions',
      {
        config: RouteWrites.browser(),
        schema: { body: pushSubscriptionSchema },
      },
      async (request, reply) => {
        const userId = await this.signedIn(request);
        this.requirePushOn();
        await this.subscriptions.save({
          userId,
          endpoint: request.body.endpoint,
          p256dh: request.body.keys.p256dh,
          auth: request.body.keys.auth,
        });
        return reply.code(204).send();
      },
    );

    app.delete(
      '/api/push/subscriptions',
      {
        config: RouteWrites.browser(),
        schema: { body: pushUnsubscribeSchema },
      },
      async (request, reply) => {
        const userId = await this.signedIn(request);
        this.requirePushOn();
        await this.subscriptions.deleteOwn({
          userId,
          endpoint: request.body.endpoint,
        });
        return reply.code(204).send();
      },
    );
  }

  private requirePushOn(): void {
    if (this.publicKey === null) {
      throw new PushNotConfiguredError();
    }
  }

  private publicKeyOrThrow(): string {
    if (this.publicKey === null) {
      throw new PushNotConfiguredError();
    }
    return this.publicKey;
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new PushSignInRequiredError();
    }
    return userId;
  }
}
