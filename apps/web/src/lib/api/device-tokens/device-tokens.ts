import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpDeviceTokensPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpDeviceTokensProps = z.input<typeof httpDeviceTokensPropsSchema>;

/** Changes to the signed-in person's devices, from the browser. Each needs a fresh passkey sign-in, or rejects with code `SESSION_NOT_FRESH`. */
export interface DeviceTokenChanges {
  /** The device's token stops working at once. Rejects with `DEVICE_NOT_FOUND` for a device that is already gone. */
  revoke(props: { deviceId: string }): Promise<void>;
}

/** Calls Mission Control's `/api/auth/device-tokens` with credentials. Failures are `MissionControlError`s carrying Mission Control's code. */
export class HttpDeviceTokens implements DeviceTokenChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpDeviceTokensProps) {
    const valid = httpDeviceTokensPropsSchema.parse(props);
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
  static inBrowser(props: { baseUrl: string }): HttpDeviceTokens {
    return new HttpDeviceTokens({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
