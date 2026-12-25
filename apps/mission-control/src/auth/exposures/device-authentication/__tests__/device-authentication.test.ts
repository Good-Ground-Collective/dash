import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';

import type { VerifiedDevice } from '#src/auth/contracts/device-token.ts';
import { RegistryDeviceAuthentication } from '#src/auth/exposures/device-authentication/device-authentication.ts';
import {
  DeviceCallerMissingError,
  DeviceTokenRequiredError,
} from '#src/auth/exposures/device-authentication/device-authentication-errors.ts';

const known: VerifiedDevice = {
  deviceId: '00000000-0000-4000-8000-0000000000a1',
  personId: '00000000-0000-4000-8000-00000000000a',
  workspaceId: null,
};

class Requests {
  static with(authorization: string | undefined): FastifyRequest {
    // SAFETY: the hook reads only `headers`, which this object supplies.
    return { headers: { authorization } } as FastifyRequest;
  }
}

const verified: string[] = [];
const authentication = new RegistryDeviceAuthentication({
  registry: {
    verify: async ({ token }) => {
      verified.push(token);
      return token === 'dash_device_known' ? known : null;
    },
  },
});

describe('RegistryDeviceAuthentication', () => {
  it('hands the route the device a known bearer belongs to', async () => {
    const request = Requests.with('Bearer dash_device_known');

    await authentication.require()(request);

    expect(authentication.device(request)).toEqual(known);
  });

  it.each([
    ['no authorization header', undefined],
    ['a bearer that is not a device token', 'Bearer dash_other'],
    ['a device token no device holds', 'Bearer dash_device_unknown'],
    ['a scheme other than Bearer', 'Basic dash_device_known'],
  ])('refuses %s', async (_name, header) => {
    await expect(
      authentication.require()(Requests.with(header)),
    ).rejects.toBeInstanceOf(DeviceTokenRequiredError);
  });

  it('does not ask the registry about a bearer that is not a device token', async () => {
    verified.length = 0;

    await expect(
      authentication.require()(Requests.with('Bearer dash_other')),
    ).rejects.toBeInstanceOf(DeviceTokenRequiredError);

    expect(verified).toEqual([]);
  });

  it('says the hook did not run when the route asks for a device without it', () => {
    expect(() => authentication.device(Requests.with(undefined))).toThrow(
      DeviceCallerMissingError,
    );
  });
});
