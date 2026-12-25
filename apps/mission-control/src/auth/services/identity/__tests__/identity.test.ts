import type { VerifiedDevice } from '#src/auth/contracts/device-token.ts';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { makeSignature } from 'better-auth/crypto';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ZodError } from 'zod';

import type { DeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import {
  BetterAuthIdentity,
  type IdentitySettings,
} from '#src/auth/services/identity/identity.ts';

const secret = 'test-secret-that-is-at-least-32-characters';
const daySeconds = 60 * 60 * 24;

const devicePersonId = '5f0c2b8e-6d1a-4c53-9a77-0b1f4e2d8a31';

type KnownDevices = Pick<DeviceRegistry, 'verify' | 'switchWorkspace'>;

/** Knows one device token, which belongs to `devicePersonId`. */
class KnownDeviceRegistry implements KnownDevices {
  async verify(props: { token: string }): Promise<VerifiedDevice | null> {
    return props.token === 'dash_device_good'
      ? { deviceId: 'd1', personId: devicePersonId, workspaceId: null }
      : null;
  }

  async switchWorkspace(): Promise<boolean> {
    return false;
  }
}

const localSettings: IdentitySettings = {
  secret,
  baseUrl: 'http://localhost:3000',
  webOrigin: 'http://localhost:5173',
  trustedOrigins: ['http://localhost:5173'],
  secureCookies: false,
};

const productionSettings: IdentitySettings = {
  secret,
  baseUrl: 'https://dash.doublel.studio/mc',
  webOrigin: 'https://dash.doublel.studio',
  trustedOrigins: ['https://dash.doublel.studio'],
  secureCookies: true,
};

class IdentityFixture {
  readonly identity: BetterAuthIdentity;

  constructor(props: {
    settings: IdentitySettings;
    deviceRegistry?: KnownDevices;
  }) {
    this.identity = new BetterAuthIdentity({
      ...props.settings,
      deviceRegistry: props.deviceRegistry,
      storage: memoryAdapter({
        user: [],
        session: [],
        account: [],
        verification: [],
        passkey: [],
        setupToken: [],
        recoveryCode: [],
        workspace: [],
        workspaceMember: [],
      }),
    });
  }

  async signIn(
    props: { image?: string; email?: string } = {},
  ): Promise<{ cookie: string; expiresAt: Date }> {
    const context = await this.identity.auth.$context;
    const person = await context.internalAdapter.createUser(
      {
        name: 'Ada',
        email: props.email ?? 'ada@example.com',
        image: props.image ?? null,
      },
      { method: 'test' },
    );
    const session = await context.internalAdapter.createSession(person.id);
    const signature = await makeSignature(session.token, secret);
    return {
      cookie: `${context.authCookies.sessionToken.name}=${session.token}.${signature}`,
      expiresAt: session.expiresAt,
    };
  }
}

describe('BetterAuthIdentity cookies and lifetime', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the local session cookie host-only and usable over http', async () => {
    const { identity } = new IdentityFixture({ settings: localSettings });

    const { sessionToken } = (await identity.auth.$context).authCookies;

    expect(sessionToken.name).toBe('better-auth.session_token');
    expect(sessionToken.attributes).toMatchObject({
      secure: false,
      httpOnly: true,
      sameSite: 'lax',
    });
    expect(sessionToken.attributes.domain).toBeUndefined();
  });

  it('issues 30-day sessions that slide forward, with a renewed cookie, once a day old', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const fixture = new IdentityFixture({ settings: localSettings });
    const { cookie, expiresAt } = await fixture.signIn();

    expect(expiresAt.toISOString()).toBe('2026-01-31T00:00:00.000Z');

    vi.setSystemTime(new Date('2026-01-03T00:00:00Z'));
    const untouched = await fixture.identity.session({
      headers: new Headers({ cookie }),
    });
    const refreshed = await fixture.identity.handle(
      new Request('http://localhost:3000/api/auth/get-session', {
        headers: { cookie },
      }),
    );
    const slid = await fixture.identity.session({
      headers: new Headers({ cookie }),
    });

    expect(untouched?.expiresAt.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(refreshed.headers.getSetCookie()).toContainEqual(
      expect.stringContaining('better-auth.session_token='),
    );
    expect(slid?.expiresAt.toISOString()).toBe('2026-02-02T00:00:00.000Z');
  });
});

describe('BetterAuthIdentity production cookies', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('names the production session cookie with the __Host- prefix, host-only, Secure, HttpOnly and SameSite=Lax', async () => {
    const { identity } = new IdentityFixture({ settings: productionSettings });

    const { sessionToken } = (await identity.auth.$context).authCookies;

    expect(sessionToken.name).toBe('__Host-better-auth.session_token');
    expect(sessionToken.attributes).toMatchObject({
      secure: true,
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 30 * daySeconds,
    });
    expect(sessionToken.attributes.domain).toBeUndefined();
  });

  it('sends the production session cookie as a raw __Host- Set-Cookie with Secure, Path=/ and no Domain', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const fixture = new IdentityFixture({ settings: productionSettings });
    const { cookie } = await fixture.signIn();

    vi.setSystemTime(new Date('2026-01-03T00:00:00Z'));
    const refreshed = await fixture.identity.handle(
      new Request('https://dash.doublel.studio/api/auth/get-session', {
        headers: { cookie },
      }),
    );

    const [header] = refreshed.headers.getSetCookie();
    expect(header).toMatch(/^__Host-better-auth\.session_token=/u);
    expect(header).toContain('; Secure');
    expect(header).toContain('; Path=/');
    expect(header).not.toMatch(/domain=/iu);
    expect(refreshed.headers.getSetCookie()).toHaveLength(1);
  });

  it('prefixes every cookie it can set with __Host-, so none carries the shadowable name', async () => {
    const { identity } = new IdentityFixture({ settings: productionSettings });

    const cookies = (await identity.auth.$context).authCookies;

    for (const cookie of Object.values(cookies)) {
      expect(cookie.name.startsWith('__Host-better-auth.')).toBe(true);
      expect(cookie.attributes.domain).toBeUndefined();
    }
  });

  it('routes /api/auth on the stripped path although its public address carries /mc', async () => {
    const { identity } = new IdentityFixture({ settings: productionSettings });

    const response = await identity.handle(
      new Request('https://dash.doublel.studio/api/auth/get-session'),
    );

    expect(response.status).toBe(200);
    expect(identity.baseUrl).toBe('https://dash.doublel.studio/mc');
  });
});

describe('BetterAuthIdentity sessions', () => {
  it('reads the session as a principal with its kind', async () => {
    const fixture = new IdentityFixture({ settings: localSettings });
    const { cookie } = await fixture.signIn();

    const session = await fixture.identity.session({
      headers: new Headers({ cookie }),
    });

    expect(session).toMatchObject({ kind: 'user' });
    expectTypeOf<NonNullable<typeof session>['kind']>().toEqualTypeOf<
      'user' | 'service'
    >();
  });

  it('sends the person’s photo as `image` in the session the web reads', async () => {
    const fixture = new IdentityFixture({ settings: localSettings });
    const image = 'https://avatars.githubusercontent.com/u/583231?v=4&s=72';
    const { cookie } = await fixture.signIn({ image });

    const response = await fixture.identity.handle(
      new Request('http://localhost:3000/api/auth/get-session', {
        headers: { cookie },
      }),
    );

    expect(await response.json()).toMatchObject({ user: { image } });
  });

  it('reads no session without a cookie', async () => {
    const fixture = new IdentityFixture({ settings: localSettings });

    expect(await fixture.identity.session({ headers: new Headers() })).toBe(
      null,
    );
  });
});

describe('BetterAuthIdentity device bearers', () => {
  it('resolves a device bearer to the device’s person', async () => {
    const fixture = new IdentityFixture({
      settings: localSettings,
      deviceRegistry: new KnownDeviceRegistry(),
    });

    const session = await fixture.identity.session({
      headers: new Headers({ authorization: 'bearer  dash_device_good ' }),
    });

    expect(session).toMatchObject({
      principalId: devicePersonId,
      kind: 'user',
      workspaceId: null,
    });
    expect(session?.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('fails closed on an invalid device bearer even with a valid cookie', async () => {
    const fixture = new IdentityFixture({
      settings: localSettings,
      deviceRegistry: new KnownDeviceRegistry(),
    });
    const { cookie } = await fixture.signIn();

    const session = await fixture.identity.session({
      headers: new Headers({
        authorization: 'Bearer dash_device_bad',
        cookie,
      }),
    });

    expect(session).toBeNull();
  });
});

describe('BetterAuthIdentity device bearer precedence', () => {
  it('prefers a valid device bearer over another person’s cookie', async () => {
    const fixture = new IdentityFixture({
      settings: localSettings,
      deviceRegistry: new KnownDeviceRegistry(),
    });
    const { cookie } = await fixture.signIn({ email: 'grace@example.com' });

    const session = await fixture.identity.session({
      headers: new Headers({
        authorization: 'Bearer dash_device_good',
        cookie,
      }),
    });

    expect(session?.principalId).toBe(devicePersonId);
  });

  it('leaves an API-key bearer to the cookie', async () => {
    const fixture = new IdentityFixture({
      settings: localSettings,
      deviceRegistry: new KnownDeviceRegistry(),
    });
    const { cookie } = await fixture.signIn();

    const session = await fixture.identity.session({
      headers: new Headers({ authorization: 'Bearer dash_live_x', cookie }),
    });

    expect(session).not.toBeNull();
    expect(session?.principalId).not.toBe(devicePersonId);
  });

  it('reads no session for a device bearer when no registry is injected', async () => {
    const fixture = new IdentityFixture({ settings: localSettings });
    const { cookie } = await fixture.signIn();

    const session = await fixture.identity.session({
      headers: new Headers({
        authorization: 'Bearer dash_device_good',
        cookie,
      }),
    });

    expect(session).toBeNull();
  });

  it('rejects a secret shorter than 32 characters', () => {
    expect(
      () =>
        new IdentityFixture({ settings: { ...localSettings, secret: 'x' } }),
    ).toThrow(ZodError);
  });
});
