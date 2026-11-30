import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type BrowserSubscription,
  publicKeyResponseSchema,
} from '#lib/push/push-contracts.ts';

export const httpPushRegistryPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpPushRegistryProps = z.input<typeof httpPushRegistryPropsSchema>;

/** The browsers Mission Control sends the signed-in person's notifications to. */
export interface PushRegistry {
  /** The key a browser subscribes with. Rejects with a `MissionControlError` of status 409 while push is not configured. */
  publicKey(): Promise<string>;
  /** Adds the browser, or leaves it as it was when it is already registered. */
  register(subscription: BrowserSubscription): Promise<void>;
  /** Stops notifications to the browser with `endpoint`. */
  unregister(props: { endpoint: string }): Promise<void>;
}

/** Calls Mission Control's `/api/push` with credentials. Failures are `MissionControlError`s. */
export class HttpPushRegistry implements PushRegistry {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpPushRegistryProps) {
    const valid = httpPushRegistryPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async publicKey(): Promise<string> {
    const path = HttpPushRegistry.KEY_PATH;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
    });

    const body = await this.endpoint.read({
      path,
      response,
      schema: publicKeyResponseSchema,
    });
    return body.publicKey;
  }

  async register(subscription: BrowserSubscription): Promise<void> {
    await this.send({ method: 'POST', body: subscription });
  }

  async unregister(props: { endpoint: string }): Promise<void> {
    await this.send({ method: 'DELETE', body: { endpoint: props.endpoint } });
  }

  private async send(props: { method: string; body: object }): Promise<void> {
    const path = HttpPushRegistry.SUBSCRIPTIONS_PATH;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: props.method,
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props.body),
    });

    if (response.ok) return;
    await this.endpoint.read({ path, response, schema: z.unknown() });
  }

  static readonly KEY_PATH = 'api/push/public-key';
  static readonly SUBSCRIPTIONS_PATH = 'api/push/subscriptions';

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpPushRegistry {
    return new HttpPushRegistry({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
