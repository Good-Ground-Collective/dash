import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { z } from 'zod';
import {
  missionControlBaseUrlSchema,
  type Passkey,
  passkeySchema,
} from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import { PasskeyAuthError } from '#lib/auth/passkey-auth-error.ts';
import {
  authenticationOptionsSchema,
  BrowserWebAuthnCeremonies,
  registrationOptionsSchema,
  type WebAuthnCeremonies,
} from '#lib/auth/web-authn-ceremonies.ts';

export const setupEnrolmentSchema = z.object({ enrolment: z.string() });

export const setupCheckedSchema = z.object({ valid: z.literal(true) });

export const inviteEnrolmentSchema = z.object({ enrolment: z.string() });

export const recoveryEnrolmentSchema = z.object({ enrolment: z.string() });

/** The account an enrolment's registration options are for. Without a name, the page can't show whose passkey it is, so it doesn't continue. */
export const enrolmentAccountSchema = z.object({
  user: z.object({ name: z.string().trim().min(1) }),
});

const acknowledgedSchema = z.looseObject({});

export const missionControlFailureSchema = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
});

export const httpPasskeyAuthPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  ceremonies: z.custom<WebAuthnCeremonies>(),
});

export type HttpPasskeyAuthProps = z.input<typeof httpPasskeyAuthPropsSchema>;

/** Registration options for an enrolment, fetched before the ceremony so the page can say whose account the passkey is for. */
export interface PreparedEnrolment {
  /** The account's email, from the options' `user.name`. */
  account: string;
  options: PublicKeyCredentialCreationOptionsJSON;
}

/** Passkey ceremonies and passkey changes against Mission Control, from the browser. Reads go through `HttpMissionControl`. */
export interface PasskeyAuth {
  /** Confirms the setup token is the current one, without spending it. Rejects like `setUp` does. */
  checkSetupToken(props: { token: string }): Promise<void>;
  /** Trades the setup token for an enrolment, enrols a passkey and signs the new person in, as the owner of the workspace named. */
  setUp(props: {
    token: string;
    name: string;
    email: string;
    workspaceName: string;
  }): Promise<void>;
  /** Trades an invite link's token, a name and an email for an enrolment, which `prepareEnrolment` and `enrol` turn into an account. */
  acceptInvite(props: {
    token: string;
    name: string;
    email: string;
  }): Promise<string>;
  /** Signs in with a passkey. With `autofill`, waits for the browser's passkey autofill instead of prompting. */
  signIn(props: { autofill: boolean }): Promise<void>;
  /** Trades an email and an unused recovery code for an enrolment. Rejects with `RECOVERY_REJECTED` or `RECOVERY_RATE_LIMITED`, neither of which says whether the email exists. */
  redeemRecoveryCode(props: { email: string; code: string }): Promise<string>;
  /** Fetches registration options for an enrolment. Rejects with `PASSKEY_ENROLMENT_REJECTED` when it has expired or was spent. */
  prepareEnrolment(props: { enrolment: string }): Promise<PreparedEnrolment>;
  /** Registers a passkey with prepared options and signs in with it. */
  enrol(props: { prepared: PreparedEnrolment }): Promise<void>;
  signOut(): Promise<void>;
  /** Registers another passkey for the signed-in person and returns it. With `onAnotherDevice`, asks for a roaming one, such as a phone over the hybrid transport, so the browser offers its QR code first. */
  addPasskey(props: {
    name?: string;
    onAnotherDevice?: boolean;
  }): Promise<Passkey>;
  renamePasskey(props: { id: string; name: string }): Promise<void>;
  removePasskey(props: { id: string }): Promise<void>;
}

/** Calls Mission Control's `/api/auth` with credentials and runs WebAuthn ceremonies in between. */
export class HttpPasskeyAuth implements PasskeyAuth {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly ceremonies: WebAuthnCeremonies;

  constructor(props: HttpPasskeyAuthProps) {
    const valid = httpPasskeyAuthPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.ceremonies = valid.ceremonies;
  }

  async checkSetupToken(props: { token: string }): Promise<void> {
    await this.post({
      path: 'setup/check',
      body: JSON.stringify({ token: props.token }),
      schema: setupCheckedSchema,
    });
  }

  async setUp(props: {
    token: string;
    name: string;
    email: string;
    workspaceName: string;
  }): Promise<void> {
    const { enrolment } = await this.post({
      path: 'setup/begin',
      body: JSON.stringify(props),
      schema: setupEnrolmentSchema,
    });
    await this.register({ context: enrolment, createSession: true });
  }

  async acceptInvite(props: {
    token: string;
    name: string;
    email: string;
  }): Promise<string> {
    const { enrolment } = await this.post({
      path: 'invites/begin',
      body: JSON.stringify(props),
      schema: inviteEnrolmentSchema,
    });
    return enrolment;
  }

  async signIn(props: { autofill: boolean }): Promise<void> {
    const options = await this.get({
      path: 'passkey/generate-authenticate-options',
      schema: authenticationOptionsSchema,
    });
    const response = await this.ceremonies.authenticate({
      options,
      autofill: props.autofill,
    });
    await this.post({
      path: 'passkey/verify-authentication',
      body: JSON.stringify({ response }),
      schema: acknowledgedSchema,
    });
  }

  async redeemRecoveryCode(props: {
    email: string;
    code: string;
  }): Promise<string> {
    const { enrolment } = await this.post({
      path: 'recovery/redeem',
      body: JSON.stringify(props),
      schema: recoveryEnrolmentSchema,
    });
    return enrolment;
  }

  async prepareEnrolment(props: {
    enrolment: string;
  }): Promise<PreparedEnrolment> {
    const options = await this.registrationOptions({
      context: props.enrolment,
    });
    const named = enrolmentAccountSchema.safeParse(options);
    if (!named.success) {
      throw new PasskeyAuthError({
        code: 'ENROLMENT_ACCOUNT_MISSING',
        message: 'Mission Control’s registration options named no account.',
        status: 0,
      });
    }
    return { account: named.data.user.name, options };
  }

  async enrol(props: { prepared: PreparedEnrolment }): Promise<void> {
    await this.completeRegistration({
      options: props.prepared.options,
      createSession: true,
      schema: acknowledgedSchema,
    });
  }

  async signOut(): Promise<void> {
    await this.post({
      path: 'sign-out',
      body: '{}',
      schema: acknowledgedSchema,
    });
  }

  async addPasskey(props: {
    name?: string;
    onAnotherDevice?: boolean;
  }): Promise<Passkey> {
    const anotherDevice = props.onAnotherDevice === true;
    const options = await this.registrationOptions({
      attachment: anotherDevice ? 'cross-platform' : undefined,
    });
    return this.completeRegistration({
      options: anotherDevice ? { ...options, hints: ['hybrid'] } : options,
      name: props.name,
      schema: passkeySchema,
    });
  }

  async renamePasskey(props: { id: string; name: string }): Promise<void> {
    await this.post({
      path: 'passkey/update-passkey',
      body: JSON.stringify(props),
      schema: acknowledgedSchema,
    });
  }

  async removePasskey(props: { id: string }): Promise<void> {
    await this.post({
      path: 'passkey/delete-passkey',
      body: JSON.stringify(props),
      schema: acknowledgedSchema,
    });
  }

  private async register(props: {
    context: string;
    createSession: boolean;
  }): Promise<void> {
    await this.completeRegistration({
      options: await this.registrationOptions({ context: props.context }),
      createSession: props.createSession,
      schema: acknowledgedSchema,
    });
  }

  /** `attachment` is Better Auth's `authenticatorAttachment` query, which it copies into `authenticatorSelection`. */
  private async registrationOptions(props: {
    context?: string | undefined;
    attachment?: 'cross-platform' | undefined;
  }): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const query = new URLSearchParams();
    if (props.context !== undefined) query.set('context', props.context);
    if (props.attachment !== undefined) {
      query.set('authenticatorAttachment', props.attachment);
    }
    return this.get({
      path: `passkey/generate-register-options?${query.toString()}`,
      schema: registrationOptionsSchema,
    });
  }

  /** Runs the ceremony and verifies it. Mission Control answers with the new passkey. */
  private async completeRegistration<T>(props: {
    options: PublicKeyCredentialCreationOptionsJSON;
    name?: string | undefined;
    createSession?: boolean | undefined;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.ceremonies.register({
      options: props.options,
    });
    return this.post({
      path: 'passkey/verify-registration',
      body: JSON.stringify({
        response,
        name: props.name,
        createSession: props.createSession,
      }),
      schema: props.schema,
    });
  }

  private async get<T>(props: {
    path: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    return this.send({
      path: props.path,
      schema: props.schema,
      init: { headers: { accept: 'application/json' } },
    });
  }

  /** POSTs `body`, already JSON. */
  private async post<T>(props: {
    path: string;
    body: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    return this.send({
      path: props.path,
      schema: props.schema,
      init: {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: props.body,
      },
    });
  }

  /** Turns a non-2xx answer into a `PasskeyAuthError` carrying Mission Control's code. */
  private async send<T>(props: {
    path: string;
    schema: z.ZodType<T>;
    init: RequestInit;
  }): Promise<T> {
    const response = await this.fetcher(
      this.endpoint.url(`api/auth/${props.path}`),
      { ...props.init, credentials: 'include' },
    );
    const text = await response.text();

    if (!response.ok) {
      const failure = missionControlFailureSchema.safeParse(
        text === '' ? {} : JSON.parse(text),
      );
      throw new PasskeyAuthError({
        code: (failure.success ? failure.data.code : undefined) ?? 'UNKNOWN',
        message: failure.success ? failure.data.message : undefined,
        status: response.status,
        retryAfterSeconds: PasskeyAuthError.retryAfterSeconds(
          response.headers.get('retry-after'),
        ),
      });
    }
    return props.schema.parse(text === '' ? null : JSON.parse(text));
  }

  /** The client the browser uses: global `fetch` and the browser's WebAuthn. */
  static inBrowser(props: { baseUrl: string }): HttpPasskeyAuth {
    return new HttpPasskeyAuth({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
      ceremonies: new BrowserWebAuthnCeremonies(),
    });
  }
}
