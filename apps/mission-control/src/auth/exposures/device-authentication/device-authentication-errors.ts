/** Fastify answers with `statusCode` and `code`. */
export class DeviceTokenRequiredError extends Error {
  override name = 'DeviceTokenRequiredError';
  readonly statusCode = 401;
  readonly code = 'DEVICE_TOKEN_REQUIRED';

  constructor() {
    super(
      'Send a device token as `Authorization: Bearer dash_device_…`. A browser sign-in does not work here.',
    );
  }
}

export class DeviceCallerMissingError extends Error {
  override name = 'DeviceCallerMissingError';

  constructor() {
    super(
      'No device on this request. Add the route’s `onRequest` hook from `deviceAuthentication.require`.',
    );
  }
}
