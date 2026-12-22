import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { VerifiedDevice } from '#src/auth/contracts/device-token.ts';
import {
  DeviceCallerMissingError,
  DeviceTokenRequiredError,
} from '#src/auth/exposures/device-authentication/device-authentication-errors.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import type { DeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';

const authenticationPropsSchema = z.object({
  registry: z.custom<Pick<DeviceRegistry, 'verify'>>(),
});

export type DeviceRequestHook = (request: FastifyRequest) => Promise<void>;

/** How phone-facing routes authenticate: the device token a phone signed in with, sent as a bearer. A browser's cookie never counts. */
export interface DeviceAuthentication {
  /** A Fastify `onRequest` hook that admits only a known device token: 401 `DEVICE_TOKEN_REQUIRED` without a bearer, with a bearer that is not a device token, or with one no device holds. It runs before body validation, so an unauthenticated caller learns nothing about the route's schema. */
  require(): DeviceRequestHook;
  /** The device a `require` hook admitted for this request. */
  device(request: FastifyRequest): VerifiedDevice;
}

/** Checks the bearer against the device registry. */
export class RegistryDeviceAuthentication implements DeviceAuthentication {
  private readonly registry: Pick<DeviceRegistry, 'verify'>;
  private readonly devices = new WeakMap<FastifyRequest, VerifiedDevice>();

  constructor(props: z.input<typeof authenticationPropsSchema>) {
    this.registry = authenticationPropsSchema.parse(props).registry;
  }

  require(): DeviceRequestHook {
    return async (request) => {
      const token = deviceBearerPattern.exec(
        request.headers.authorization ?? '',
      )?.[1];
      if (token === undefined) {
        throw new DeviceTokenRequiredError();
      }

      const device = await this.registry.verify({ token });
      if (device === null) {
        throw new DeviceTokenRequiredError();
      }
      this.devices.set(request, device);
    };
  }

  device(request: FastifyRequest): VerifiedDevice {
    const device = this.devices.get(request);
    if (device === undefined) {
      throw new DeviceCallerMissingError();
    }
    return device;
  }
}
