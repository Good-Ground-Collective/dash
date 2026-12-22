import { z } from 'zod';

import type { DeviceAuthentication } from '#src/auth/exposures/device-authentication/device-authentication.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { apnsRegistrationSchema } from '#src/push/contracts/apns-registration.ts';
import type { ApnsRegistrationRepository } from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';

const apnsRoutesPropsSchema = z.object({
  registrations:
    z.custom<Pick<ApnsRegistrationRepository, 'save' | 'deleteForDevice'>>(),
  devices: z.custom<DeviceAuthentication>(),
});

/**
 * For the Dash iPhone app, signed in with its device token: `PUT /api/push/apns` stores the
 * phone's APNs token and environment (sending it again replaces them) and `DELETE /api/push/apns`
 * removes it. Both answer 204 and need no Web Push configuration.
 */
export class ApnsRoutes {
  private readonly registrations: Pick<
    ApnsRegistrationRepository,
    'save' | 'deleteForDevice'
  >;
  private readonly devices: DeviceAuthentication;

  constructor(props: z.input<typeof apnsRoutesPropsSchema>) {
    const parsed = apnsRoutesPropsSchema.parse(props);
    this.registrations = parsed.registrations;
    this.devices = parsed.devices;
  }

  register(app: ZodFastifyInstance): void {
    app.put(
      '/api/push/apns',
      {
        config: RouteWrites.machine(
          'The Dash iPhone app registers its APNs token with its device bearer token.',
        ),
        onRequest: this.devices.require(),
        schema: { body: apnsRegistrationSchema },
      },
      async (request, reply) => {
        const device = this.devices.device(request);
        await this.registrations.save({
          deviceTokenId: device.deviceId,
          userId: device.personId,
          apnsToken: request.body.token.toLowerCase(),
          environment: request.body.environment,
        });
        return reply.code(204).send();
      },
    );

    app.delete(
      '/api/push/apns',
      {
        config: RouteWrites.machine(
          'The Dash iPhone app removes its APNs token with its device bearer token.',
        ),
        onRequest: this.devices.require(),
      },
      async (request, reply) => {
        await this.registrations.deleteForDevice({
          deviceTokenId: this.devices.device(request).deviceId,
        });
        return reply.code(204).send();
      },
    );
  }
}
