import {
  type Auth,
  betterAuth,
  type BetterAuthOptions,
  type BetterAuthPlugin,
} from 'better-auth';
import { z } from 'zod';

import { principalKindSchema } from '#src/auth/contracts/principal.ts';
import type { AuthStorage } from '#src/auth/repositories/auth-store/auth-store.ts';
import type { DeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import {
  freshSessionSeconds,
  MaxAgeFreshSession,
} from '#src/auth/services/fresh-session/fresh-session.ts';
import {
  FreshSessionOwner,
  type SessionOwner,
} from '#src/auth/services/session-owner/session-owner.ts';
import { SessionNotFreshError } from '#src/auth/errors.ts';
import { WebAuthnPasskeys } from '#src/auth/services/passkeys/passkeys.ts';
import {
  KindPrincipalGuard,
  type PrincipalGuard,
} from '#src/auth/services/principal-guard/principal-guard.ts';
import {
  CodeRecovery,
  type Recovery,
} from '#src/auth/services/recovery/recovery.ts';
import { type Setup, TokenSetup } from '#src/auth/services/setup/setup.ts';
import {
  publicBaseUrlSchema,
  webOriginSchema,
} from '#src/platform/definitions/config/web-address-schemas.ts';
import {
  type InviteEnrolment,
  LinkInviteEnrolment,
} from '#src/workspaces/services/invite-enrolment/invite-enrolment.ts';
import { LastUsedSessionWorkspace } from '#src/workspaces/services/session-workspace/session-workspace.ts';

/** What `Identity` needs of the device registry. */
type IdentityDevices = Pick<DeviceRegistry, 'verify' | 'switchWorkspace'>;

/** An `Authorization` header carrying a device token, whose capture group is the token. The one definition: the HTTP server's Origin-check exemption uses it too. */
export const deviceBearerPattern = /^Bearer\s+(dash_device_\S+)\s*$/iu;
const daySeconds = 60 * 60 * 24;
const sessionLifetimeSeconds = 30 * daySeconds;
const sessionRefreshAfterSeconds = daySeconds;
const hostCookiePrefix = '__Host-better-auth';

export const identitySettingsSchema = z.object({
  secret: z
    .string()
    .min(32)
    .describe('Signs session cookies and encrypts Better Auth secrets.'),
  baseUrl: publicBaseUrlSchema.describe(
    "Mission Control's public address on the web app's host, such as https://dash.doublel.studio/mc.",
  ),
  webOrigin: webOriginSchema.describe(
    'The web app, where passkey ceremonies run. Its host is the passkey relying party id.',
  ),
  trustedOrigins: z
    .array(webOriginSchema)
    .readonly()
    .describe(
      'Origins allowed to make credentialed calls: the CORS allowlist.',
    ),
  secureCookies: z
    .boolean()
    .describe(
      'Marks cookies `Secure` and `__Host-` prefixed, which keeps them host-only and unsettable by any other host.',
    ),
  rateLimitMax: z
    .number()
    .int()
    .positive()
    .default(100)
    .describe(
      "How many requests one client address may make to one auth endpoint within Better Auth's rate-limit window before further ones are refused with 429. Endpoints with a stricter built-in Better Auth limit, such as sign-in and sign-up, keep their own. The setup, recovery and bench key-poll endpoints are exempt.",
    ),
});

export type IdentitySettings = z.input<typeof identitySettingsSchema>;

export const principalSessionSchema = z.object({
  principalId: z.uuid(),
  kind: principalKindSchema,
  expiresAt: z.date(),
  workspaceId: z
    .uuid()
    .nullable()
    .describe(
      'The workspace this session or phone is acting in. It says nothing about membership, which `SignedInMember` checks.',
    ),
});

export type PrincipalSession = z.infer<typeof principalSessionSchema>;

/** The part of Better Auth's session payload Dash reads. Better Auth's own types don't carry plugin fields. */
export const betterAuthSessionSchema = z.object({
  user: z.object({ id: z.uuid(), kind: principalKindSchema }),
  session: z.object({
    token: z.string(),
    expiresAt: z.date(),
    activeWorkspaceId: z.uuid().nullish(),
  }),
});

export interface Identity {
  /** Mission Control's public address, which relative request URLs resolve against. */
  readonly baseUrl: string;
  readonly basePath: string;
  /** Better Auth's server API and context, for plugins and tests that need its internals. */
  readonly auth: Auth;
  /** Refuses web sessions and passkeys to service principals. Sessionless passkey flows call its `assertPerson`. */
  readonly guard: PrincipalGuard;
  /** Bootstraps the first person with a one-time setup token. */
  readonly setup: Setup;
  /** Recovery codes and break-glass links, both ending in a new passkey. */
  readonly recovery: Recovery;
  /** Run at boot: a setup token to log once while nobody has signed up, otherwise `null`. */
  issueSetupToken(): Promise<string | null>;
  /** Answers one request to a path under `basePath`. */
  handle(request: Request): Promise<Response>;
  /** The principal behind the request: a `Bearer dash_device_…` header is read first and fails closed, so an unknown, revoked or unverifiable device token gives `null` without the cookie being read. Otherwise the session cookie's principal, or `null` without a valid session. Read-only: sessions slide through `/api/auth/get-session`, which can set the renewed cookie. */
  session(props: { headers: Headers }): Promise<PrincipalSession | null>;
  /** Makes `workspaceId` the active workspace of the caller `session` would find: the device token's for a device bearer, else the cookie session's. It doesn't check membership. `false` without such a caller. */
  switchWorkspace(props: {
    headers: Headers;
    workspaceId: string;
  }): Promise<boolean>;
  /** Resolves when the caller is a person whose cookie session started recently enough to change something that can't be undone. Rejects with `SessionNotFreshError` for an older session, without one, and for a device token, which carries no sign-in time. `action` completes “Only a person can …”. */
  assertFreshSignIn(props: { headers: Headers; action: string }): Promise<void>;
}

/** Endpoints limited by their own throttle rather than Better Auth's per-address one: a process-wide one for setup and recovery, and the device flow's `slow_down` for a bench's key poll. */
const globallyThrottledPaths = [
  '/setup/check',
  '/setup/begin',
  '/recovery/redeem',
  '/bench-pairing/key',
];

/**
 * Better Auth configured for Dash: principals in `user`, passkeys as the only sign-in, 30-day
 * sliding sessions in an HttpOnly, SameSite=Lax cookie, fresh for 15 minutes after sign-in. Where
 * cookies are secure, every one Better Auth sets is named `__Host-better-auth.*` with `Secure` and
 * `Path=/` and no `Domain`, so no other host under the site can set or shadow it. Better Auth's own
 * `useSecureCookies` would prepend `__Secure-` to that name, so it stays off and the prefix and
 * `Secure` attribute are set directly. Better Auth takes a `baseURL` path as its route prefix and
 * ignores `basePath`, but the proxy strips `/mc` before a request arrives, so it is given the origin
 * alone and routes `/api/auth/*`. The origin check is pinned on because Better Auth skips it when
 * NODE_ENV is `test`, which would let tests pass that production would fail. The rate limiter is
 * pinned on for the same reason: Better Auth otherwise enables it only when NODE_ENV is `production`.
 * It keys on the client address, which isn't trusted behind the proxy, so it skips the setup and
 * recovery endpoints, each with its own process-wide throttle, and a bench's key poll, which the
 * device flow slows with `slow_down`. The limiter counts every allowed request as fresh activity,
 * so a poll every few seconds never lets its window lapse and would be refused once the polls pass
 * `rateLimitMax`.
 */
export class BetterAuthIdentity implements Identity {
  readonly auth: Auth;
  readonly baseUrl: string;
  readonly basePath = '/api/auth';
  readonly guard: PrincipalGuard = new KindPrincipalGuard();
  readonly setup: Setup = new TokenSetup();
  readonly recovery: Recovery;
  private readonly invites: InviteEnrolment = new LinkInviteEnrolment();
  private readonly deviceRegistry: IdentityDevices | undefined;
  private readonly freshOwner: SessionOwner = new FreshSessionOwner({
    freshSession: new MaxAgeFreshSession({
      maxAgeSeconds: freshSessionSeconds,
    }),
  });

  constructor(
    props: {
      storage: AuthStorage;
      /** Further plugins, such as API keys and the service-account endpoints. */
      plugins?: readonly BetterAuthPlugin[];
      /** Resolves device bearer tokens. Without it, a device bearer never resolves to a person. */
      deviceRegistry?: IdentityDevices | undefined;
    } & IdentitySettings,
  ) {
    const settings = identitySettingsSchema.parse(props);
    this.baseUrl = settings.baseUrl;
    this.deviceRegistry = props.deviceRegistry;
    this.recovery = new CodeRecovery({
      webOrigin: settings.webOrigin,
      freshSession: new MaxAgeFreshSession({
        maxAgeSeconds: freshSessionSeconds,
      }),
    });
    const passkeys = new WebAuthnPasskeys({
      guard: this.guard,
      sources: [this.setup, this.recovery, this.invites],
      webOrigin: settings.webOrigin,
      freshAgeSeconds: freshSessionSeconds,
    });
    this.auth = betterAuth<BetterAuthOptions>({
      appName: 'Dash',
      baseURL: new URL(settings.baseUrl).origin,
      basePath: this.basePath,
      secret: settings.secret,
      database: props.storage,
      trustedOrigins: [...settings.trustedOrigins],
      plugins: [
        this.guard.plugin,
        this.setup.plugin,
        this.recovery.plugin,
        this.invites.plugin,
        ...passkeys.plugins,
        new LastUsedSessionWorkspace().plugin,
        ...(props.plugins ?? []),
      ],
      session: {
        expiresIn: sessionLifetimeSeconds,
        updateAge: sessionRefreshAfterSeconds,
        freshAge: freshSessionSeconds,
      },
      advanced: {
        database: { generateId: 'uuid' },
        disableOriginCheck: false,
        useSecureCookies: false,
        ...(settings.secureCookies && { cookiePrefix: hostCookiePrefix }),
        defaultCookieAttributes: {
          httpOnly: true,
          sameSite: 'lax',
          secure: settings.secureCookies,
        },
      },
      rateLimit: this.rateLimit(settings.rateLimitMax),
      telemetry: { enabled: false },
    });
  }

  async issueSetupToken(): Promise<string | null> {
    return this.setup.issue({ context: await this.auth.$context });
  }

  async handle(request: Request): Promise<Response> {
    return this.auth.handler(request);
  }

  async session(props: { headers: Headers }): Promise<PrincipalSession | null> {
    const token = this.deviceBearer(props);
    if (token !== undefined) {
      const device = (await this.deviceRegistry?.verify({ token })) ?? null;
      if (device === null) {
        return null;
      }
      return principalSessionSchema.parse({
        principalId: device.personId,
        kind: 'user',
        expiresAt: new Date(Date.now() + sessionLifetimeSeconds * 1000),
        workspaceId: device.workspaceId,
      });
    }

    const found = await this.cookieSession(props);
    if (found === null) {
      return null;
    }

    return principalSessionSchema.parse({
      principalId: found.user.id,
      kind: found.user.kind,
      expiresAt: found.session.expiresAt,
      workspaceId: found.session.activeWorkspaceId ?? null,
    });
  }

  async switchWorkspace(props: {
    headers: Headers;
    workspaceId: string;
  }): Promise<boolean> {
    const token = this.deviceBearer(props);
    if (token !== undefined) {
      const device = (await this.deviceRegistry?.verify({ token })) ?? null;
      if (device === null) {
        return false;
      }
      return (
        (await this.deviceRegistry?.switchWorkspace({
          deviceId: device.deviceId,
          workspaceId: props.workspaceId,
        })) ?? false
      );
    }

    const found = await this.cookieSession(props);
    if (found === null) {
      return false;
    }

    const context = await this.auth.$context;
    await context.internalAdapter.updateSession(found.session.token, {
      activeWorkspaceId: props.workspaceId,
    });
    return true;
  }

  async assertFreshSignIn(props: {
    headers: Headers;
    action: string;
  }): Promise<void> {
    const found =
      this.deviceBearer(props) === undefined
        ? await this.auth.api.getSession({
            headers: props.headers,
            query: { disableRefresh: true },
          })
        : null;
    if (found === null) {
      throw new SessionNotFreshError({
        freshMinutes: freshSessionSeconds / 60,
      });
    }

    this.freshOwner.freshPerson({ session: found, action: props.action });
  }

  private deviceBearer(props: { headers: Headers }): string | undefined {
    return deviceBearerPattern.exec(
      props.headers.get('authorization') ?? '',
    )?.[1];
  }

  private async cookieSession(props: {
    headers: Headers;
  }): Promise<z.infer<typeof betterAuthSessionSchema> | null> {
    const found = await this.auth.api.getSession({
      headers: props.headers,
      query: { disableRefresh: true },
    });
    return found === null ? null : betterAuthSessionSchema.parse(found);
  }

  private rateLimit(max: number): BetterAuthOptions['rateLimit'] {
    return {
      enabled: true,
      max,
      customRules: Object.fromEntries(
        globallyThrottledPaths.map((path) => [path, false]),
      ),
    };
  }
}
