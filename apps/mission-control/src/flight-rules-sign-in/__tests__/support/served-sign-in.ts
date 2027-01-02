import { createHash } from 'node:crypto';
import type { OutgoingHttpHeader } from 'node:http';

import { z } from 'zod';

import { FakeAtlassianSignIn } from '#src/flight-rules-sign-in/__tests__/support/fake-atlassian-sign-in.ts';
import { FlightRulesSignInModule } from '#src/flight-rules-sign-in/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { FlightRulesSignInSettings } from '#src/platform/definitions/config/flight-rules-sign-in-environment.ts';
import { CapturedLog } from '#src/platform/exposures/http/__tests__/support/captured-log.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

export const signInSettings: FlightRulesSignInSettings = {
  clientId: 'flight-rules-client',
  clientSecret: 'flight-rules-client-secret-value',
  loginSecret: 'flight-rules-login-secret-that-is-long-enough',
};

export const signInPublicUrl = 'https://dash.test/mc';

export const signInPath = '/oauth/flight-rules/atlassian';

export const signInPrivateHeaders = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

export const callerVerifier = 'caller-verifier-'.padEnd(43, 'v');

export const callerChallenge = createHash('sha256')
  .update(callerVerifier)
  .digest('base64url');

export const callerState = 'caller-state-'.padEnd(22, 's');

export const atlassianCode = 'atlassian-one-time-code-value';

const servedSignInPropsSchema = z.object({
  settings: z
    .custom<FlightRulesSignInSettings | null>()
    .default(signInSettings),
});

/** The sign-in service on a real server, logging at `trace`, with a fake Atlassian. */
export class ServedSignIn {
  readonly atlassian = new FakeAtlassianSignIn();
  readonly log = new CapturedLog();
  private readonly settings: FlightRulesSignInSettings | null;
  private app: ZodFastifyInstance | undefined;

  constructor(props: z.input<typeof servedSignInPropsSchema> = {}) {
    this.settings = servedSignInPropsSchema.parse(props).settings;
  }

  async server(): Promise<ZodFastifyInstance> {
    if (this.app !== undefined) {
      return this.app;
    }

    const module = new FlightRulesSignInModule({
      settings: this.settings,
      publicUrl: signInPublicUrl,
      integrations: {
        atlassianSignIn: (app) => {
          this.atlassian.app = app;
          return this.atlassian;
        },
      },
    });

    this.app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'trace' },
      modules: [module],
    }).build();
    this.log.attach(this.app);
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
  }

  async start(query: Record<string, string> = {}) {
    const app = await this.server();
    const search = new URLSearchParams({
      port: '51000',
      challenge: callerChallenge,
      state: callerState,
      ...query,
    });
    return app.inject({ url: `${signInPath}/start?${search.toString()}` });
  }

  async callback(query: Record<string, string>) {
    const app = await this.server();
    const search = new URLSearchParams(query);
    return app.inject({ url: `${signInPath}/callback?${search.toString()}` });
  }

  /** The state a started sign-in sends to Atlassian. */
  async startedState(): Promise<string> {
    const response = await this.start();
    return ServedSignIn.parameter(response.headers.location, 'state');
  }

  /** A ticket for `state`, as the browser carries it back. */
  async ticketFor(state: string): Promise<string> {
    const response = await this.callback({ state, code: atlassianCode });
    return ServedSignIn.parameter(response.headers.location, 'ticket');
  }

  async ticket(): Promise<string> {
    return this.ticketFor(await this.startedState());
  }

  async token(body: { ticket?: string; verifier?: string }) {
    const app = await this.server();
    return app.inject({
      method: 'POST',
      url: `${signInPath}/token`,
      payload: { verifier: callerVerifier, ...body },
    });
  }

  /** The login of a sign-in taken from start to finish. */
  async login(): Promise<string> {
    const response = await this.token({ ticket: await this.ticket() });
    return response.json<{ login: string }>().login;
  }

  async renew(body: { login?: string; verifier?: string }) {
    const app = await this.server();
    return app.inject({
      method: 'POST',
      url: `${signInPath}/refresh`,
      payload: { verifier: callerVerifier, ...body },
    });
  }

  static parameter(
    location: OutgoingHttpHeader | undefined,
    name: string,
  ): string {
    return new URL(String(location)).searchParams.get(name) ?? '';
  }
}
