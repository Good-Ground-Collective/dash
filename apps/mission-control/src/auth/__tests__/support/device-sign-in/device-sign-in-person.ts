import { z } from 'zod';

import { NativeDeviceClient } from '#src/auth/__tests__/support/device-sign-in/native-device-client.ts';
import { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { passkeyWebOrigin } from '#src/auth/__tests__/support/passkey-identity.ts';

const deviceSignInPersonPropsSchema = z.object({
  browser: z.instanceof(PasskeyBrowser),
  baseUrl: z.url(),
});

/** A person with a passkey, who signs in on the web in `browser` and on any number of phones holding the same passkey. */
export class DeviceSignInPerson {
  readonly browser: PasskeyBrowser;
  private readonly baseUrl: string;

  constructor(props: z.input<typeof deviceSignInPersonPropsSchema>) {
    const parsed = deviceSignInPersonPropsSchema.parse(props);
    this.browser = parsed.browser;
    this.baseUrl = parsed.baseUrl;
  }

  /** A phone that has not signed in yet. */
  phone(): NativeDeviceClient {
    return new NativeDeviceClient({
      baseUrl: this.baseUrl,
      origin: passkeyWebOrigin,
      authenticator: this.browser.authenticator,
    });
  }

  /** The person once the suite has signed them in. */
  static required(person: DeviceSignInPerson | undefined): DeviceSignInPerson {
    if (person === undefined) {
      throw new TypeError(
        'Set DASH_TEST_DATABASE_URL to run device sign-in tests',
      );
    }
    return person;
  }
}
