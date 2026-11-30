import type { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';

/** A person at /pair: looks a code up, approves or denies it, and signs in again when Dash asks for a fresh passkey. */
export class BenchPairingPerson {
  readonly browser: PasskeyBrowser;

  constructor(props: { browser: PasskeyBrowser }) {
    this.browser = props.browser;
  }

  async lookup(userCode: string): Promise<Response> {
    return this.browser.get(
      `/bench-pairing/lookup?userCode=${encodeURIComponent(userCode)}`,
    );
  }

  async approve(props: {
    userCode: string;
    benchId: string;
    harnessUpdate?: boolean;
  }): Promise<Response> {
    return this.browser.post('/bench-pairing/approve', JSON.stringify(props));
  }

  async deny(userCode: string): Promise<Response> {
    return this.browser.post(
      '/bench-pairing/deny',
      JSON.stringify({ userCode }),
    );
  }

  async signInAgain(): Promise<Response> {
    return this.browser.signIn();
  }

  /** The person once the suite has signed them in. */
  static required(person: BenchPairingPerson | undefined): BenchPairingPerson {
    if (person === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run pairing tests');
    }
    return person;
  }
}
