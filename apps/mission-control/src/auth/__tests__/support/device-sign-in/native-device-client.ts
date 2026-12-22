import { z } from 'zod';

import {
  ceremonyOptionsSchema,
  type SoftwareAuthenticator,
} from '#src/auth/__tests__/support/software-authenticator.ts';

const nativeDeviceClientPropsSchema = z.object({
  baseUrl: z.url(),
  origin: z.url(),
  authenticator: z.custom<SoftwareAuthenticator>(),
});

/** The iOS app as Mission Control sees it over HTTP: its own cookie jar, the web origin on the two cookie calls, and no `Origin` when it signs out with only its bearer. */
export class NativeDeviceClient {
  private readonly baseUrl: string;
  private readonly origin: string;
  private readonly authenticator: SoftwareAuthenticator;
  private readonly cookies = new Map<string, string>();

  constructor(props: z.input<typeof nativeDeviceClientPropsSchema>) {
    const parsed = nativeDeviceClientPropsSchema.parse(props);
    this.baseUrl = parsed.baseUrl;
    this.origin = parsed.origin;
    this.authenticator = parsed.authenticator;
  }

  /** Whether the app still holds Mission Control's session cookie. */
  holdsSessionCookie(): boolean {
    return [...this.cookies.keys()].some((name) =>
      name.endsWith('session_token'),
    );
  }

  /** Signs in with a passkey: generate options, then verify the authenticator's answer. */
  async signIn(): Promise<Response> {
    const options = await this.send('/passkey/generate-authenticate-options', {
      method: 'GET',
    });
    if (!options.ok) {
      return options;
    }

    return this.send('/passkey/verify-authentication', {
      method: 'POST',
      body: JSON.stringify({
        response: this.authenticator.authenticate(
          ceremonyOptionsSchema.parse(await options.json()),
        ),
      }),
    });
  }

  /** Swaps the sign-in's cookie session for a device token. */
  async mint(props: { name: string }): Promise<Response> {
    return this.send('/device-tokens/mint', {
      method: 'POST',
      body: JSON.stringify({ name: props.name, platform: 'ios' }),
    });
  }

  /** Mints with the session cookie but, unlike the app, no `Origin`, as a forged cross-site request would. */
  async mintWithoutOrigin(props: { name: string }): Promise<Response> {
    return fetch(new URL('/api/auth/device-tokens/mint', this.baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: [...this.cookies]
          .map(([name, value]) => `${name}=${value}`)
          .join('; '),
      },
      body: JSON.stringify({ name: props.name, platform: 'ios' }),
    });
  }

  /** Signs the phone out with its bearer alone: no cookie and no `Origin`. */
  async signOut(props: { token: string | null }): Promise<Response> {
    const headers = new Headers({ 'content-type': 'application/json' });
    if (props.token !== null) {
      headers.set('authorization', `Bearer ${props.token}`);
    }

    return fetch(new URL('/api/auth/device-tokens/sign-out', this.baseUrl), {
      method: 'POST',
      headers,
      body: '{}',
    });
  }

  /** Calls the person route that saves a browser's time zone, with the bearer and no `Origin`. */
  async saveTimeZone(props: { token: string }): Promise<Response> {
    return fetch(new URL('/api/people/me/time-zone', this.baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${props.token}`,
      },
      body: JSON.stringify({ timeZone: 'Europe/London' }),
    });
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers({ origin: this.origin });
    if (init.body !== undefined) {
      headers.set('content-type', 'application/json');
    }
    if (this.cookies.size > 0) {
      headers.set(
        'cookie',
        [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      );
    }

    const response = await fetch(new URL(`/api/auth${path}`, this.baseUrl), {
      ...init,
      headers,
    });
    this.keepCookies(response);
    return response;
  }

  private keepCookies(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      if (value === '' || /max-age=0/iu.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }
}
