import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpDeviceRevocationPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpDeviceRevocationProps = z.input<
  typeof httpDeviceRevocationPropsSchema
>;

/** Changes to the signed-in person's devices, from the browser. Each needs a fresh passkey sign-in, or rejects with code `SESSION_NOT_FRESH`. */
export interface DeviceRevocation {
  /** The device's token stops working at once. Rejects with `DEVICE_NOT_FOUND` for a device that is already gone. */
  revoke(props: { deviceId: string }): Promise<void>;
}

/** Calls Mission Control's `/api/auth/device-tokens` with credentials. Failures are `MissionControlError`s carrying Mission Control's code. */
export class HttpDeviceRevocation implements DeviceRevocation {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpDeviceRevocationProps) {
    const valid = httpDeviceRevocationPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async revoke(props: { deviceId: string }): Promise<void> {
    const path = 'api/auth/device-tokens/revoke';

    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props),
    });

    await this.endpoint.read({ path, response, schema: z.unknown() });
  }

  /** For the page: global `fetch`, which sends the person's Mission Control session cookie because every call sets `credentials: 'include'`. */
  static inBrowser(props: { baseUrl: string }): HttpDeviceRevocation {
    return new HttpDeviceRevocation({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
