import {
  SiteAppCallRefusedError,
  SiteAppKeysUnreachableError,
} from '@dash/integrations-core';
import { generateKeyPair } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';

import { FakeForge } from '#src/__tests__/support/fake-forge.ts';
import { JiraSiteAppCallVerifier } from '#src/services/jira-site-app-call-verifier/jira-site-app-call-verifier.ts';

let forge: FakeForge;
let verifier: JiraSiteAppCallVerifier;

beforeEach(async () => {
  forge = await FakeForge.create();
  verifier = new JiraSiteAppCallVerifier({
    appId: FakeForge.APP_ID,
    environment: 'PRODUCTION',
    keysAddress: FakeForge.KEYS_ADDRESS,
    keysTimeoutMs: 200,
    fetch: forge.fetch,
  });
});

const refusal = { name: 'SiteAppCallRefusedError' };

describe('JiraSiteAppCallVerifier verifying a call', () => {
  it('answers what a signed call says, with its login and expiry', async () => {
    const login = await forge.login(3600);
    const claims = forge.claims();

    const call = await verifier.verifyCall({
      headers: await forge.headers(claims, login),
    });

    expect(call).toEqual({
      installationId: 'ari:cloud:ecosystem::installation/install-1',
      cloudId: 'cloud-1',
      site: 'example.atlassian.net',
      baseUrl: FakeForge.BASE_URL,
      environment: 'PRODUCTION',
      appVersion: '2.1.0',
      issuedAt: new Date(Number(claims['iat']) * 1000),
      login: { token: login, expiresAt: expect.any(Date) },
    });
    expect(call.login?.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 3_590_000,
    );
  });

  it('takes the site from the base address and the cloud id from its context', async () => {
    const claims = forge.claims({
      context: undefined,
      app: forge.app({
        installation: {
          contexts: [
            { cloudId: 'other', tenantApiBaseUrl: 'https://x.atlassian.net' },
            { cloudId: 'cloud-9', tenantApiBaseUrl: FakeForge.BASE_URL },
          ],
        },
      }),
    });

    const call = await verifier.verifyCall({
      headers: await forge.headers(claims),
    });

    expect(call).toMatchObject({
      cloudId: 'cloud-9',
      site: 'example.atlassian.net',
    });
  });

  it('allows a clock 10 seconds apart', async () => {
    const now = Math.floor(Date.now() / 1000);
    const headers = await forge.headers(
      forge.claims({ nbf: now + 8, exp: now - 8 }),
    );

    await expect(verifier.verifyCall({ headers })).resolves.toMatchObject({
      cloudId: 'cloud-1',
    });
  });
});

describe('JiraSiteAppCallVerifier refusing claims', () => {
  it.each([
    ['an expired token', { exp: -60 }, 'expired'],
    ['a token that is not yet valid', { nbf: 60 }, 'notYetValid'],
  ])('refuses %s', async (_title, offsets, reason) => {
    const now = Math.floor(Date.now() / 1000);
    const times = Object.fromEntries(
      Object.entries(offsets).map(([claim, offset]) => [claim, now + offset]),
    );

    await expect(
      verifier.verifyCall({
        headers: await forge.headers(forge.claims(times)),
      }),
    ).rejects.toMatchObject({ ...refusal, reason });
  });

  it.each([
    ['another issuer', { iss: 'someone-else' }, 'issuer'],
    ['another audience', { aud: 'ari:cloud:ecosystem::app/other' }, 'audience'],
    ['no issuer', { iss: undefined }, 'issuer'],
    ['no audience', { aud: undefined }, 'audience'],
    ['no expiry', { exp: undefined }, 'claims'],
    ['no start time', { nbf: undefined }, 'claims'],
    ['no issue time', { iat: undefined }, 'claims'],
    ['no app claim', { app: undefined }, 'claims'],
  ])('refuses a token with %s', async (_title, overrides, reason) => {
    const headers = await forge.headers(forge.claims(overrides));

    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason,
    });
  });
});

describe('JiraSiteAppCallVerifier refusing a base address', () => {
  it.each([
    [
      'a base address off Atlassian',
      { tenantApiBaseUrl: 'https://evil.example.com/ex/jira/cloud-1' },
    ],
    [
      'a base address without TLS',
      { tenantApiBaseUrl: 'http://example.atlassian.net/ex' },
    ],
    [
      'a look-alike base address',
      { tenantApiBaseUrl: 'https://example.atlassian.net.evil.com/ex' },
    ],
    [
      'a port in the base address',
      { tenantApiBaseUrl: 'https://example.atlassian.net:8443/ex' },
    ],
    [
      'user info in the base address',
      { tenantApiBaseUrl: 'https://someone@example.atlassian.net/ex' },
    ],
  ])('refuses a token with %s', async (_title, app) => {
    const headers = await forge.headers(forge.claims({ app: forge.app(app) }));

    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason: 'site',
    });
  });
});

describe('JiraSiteAppCallVerifier refusing an app or a site', () => {
  it.each([
    ['another app id', { id: 'ari:cloud:ecosystem::app/other' }, 'app'],
    [
      'another environment',
      { environment: { type: 'STAGING' } },
      'environment',
    ],
    ['no installation id', { installationId: undefined }, 'claims'],
    ['no base address', { tenantApiBaseUrl: undefined }, 'claims'],
  ])('refuses a token with %s', async (_title, app, reason) => {
    const headers = await forge.headers(forge.claims({ app: forge.app(app) }));

    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason,
    });
  });

  it.each([
    ['names no cloud id', { siteUrl: 'https://example.atlassian.net' }],
    [
      'names a site off Atlassian',
      { cloudId: 'c', siteUrl: 'https://localhost' },
    ],
  ])('refuses a call that %s', async (_title, context) => {
    const headers = await forge.headers(forge.claims({ context }));

    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason: 'site',
    });
  });

  it('refuses a gateway base address when no site is named', async () => {
    const headers = await forge.headers(
      forge.claims({
        context: { cloudId: 'cloud-1' },
        app: forge.app({
          tenantApiBaseUrl: 'https://api.atlassian.com/ex/jira/cloud-1',
        }),
      }),
    );

    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason: 'site',
    });
  });
});

describe('JiraSiteAppCallVerifier checking the signature', () => {
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  it.each([
    [
      'signed with another key',
      async () => {
        const other = await generateKeyPair('RS256');
        return forge.token(
          forge.claims(),
          { alg: 'RS256', kid: 'key-1' },
          other.privateKey,
        );
      },
    ],
    [
      'naming a key that is not published',
      async () => forge.token(forge.claims(), { alg: 'RS256', kid: 'key-2' }),
    ],
    ['with no signature algorithm', async () => forge.unsigned()],
    [
      'signed with a shared secret',
      async () =>
        forge.token(
          forge.claims(),
          { alg: 'HS256', kid: 'key-1' },
          new TextEncoder().encode('x'.repeat(64)),
        ),
    ],
    ['that is not a token', async () => 'not-a-token'],
  ])('refuses a token %s', async (_title, token) => {
    await expect(
      verifier.verifyCall({ headers: bearer(await token()) }),
    ).rejects.toMatchObject({ ...refusal, reason: 'unverified' });
  });

  it.each([
    ['no authorization header', {}],
    ['a Basic header', { authorization: 'Basic abc' }],
    ['a Bearer header without a token', { authorization: 'Bearer ' }],
  ])('refuses %s without asking for keys', async (_title, headers) => {
    await expect(verifier.verifyCall({ headers })).rejects.toMatchObject({
      ...refusal,
      reason: 'noToken',
    });
    expect(forge.requested).toEqual([]);
  });
});

describe('JiraSiteAppCallVerifier fetching keys', () => {
  it.each([
    [
      'fail to connect',
      async () => Promise.reject(new TypeError('fetch failed')),
    ],
    ['answer an error', async () => new Response('', { status: 500 })],
    ['answer something else', async () => new Response('<html>')],
  ])('reports keys that %s as unreachable', async (_title, keys) => {
    forge.keys = keys;

    await expect(
      verifier.verifyCall({ headers: await forge.headers() }),
    ).rejects.toBeInstanceOf(SiteAppKeysUnreachableError);
  });

  it('reports keys that take too long as unreachable', async () => {
    const slow = new JiraSiteAppCallVerifier({
      appId: FakeForge.APP_ID,
      environment: 'PRODUCTION',
      keysAddress: FakeForge.KEYS_ADDRESS,
      keysTimeoutMs: 20,
      fetch: async (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(init.signal?.reason);
          });
        }),
    });

    await expect(
      slow.verifyCall({ headers: await forge.headers() }),
    ).rejects.toBeInstanceOf(SiteAppKeysUnreachableError);
  });

  it('fetches the key set once for many calls', async () => {
    const headers = await forge.headers();

    await Promise.all([
      verifier.verifyCall({ headers }),
      verifier.verifyCall({ headers }),
    ]);
    await verifier.verifyCall({ headers });

    expect(forge.requested).toEqual([FakeForge.KEYS_ADDRESS]);
  });

  it('puts nothing of the token or the login in a refusal', async () => {
    const login = await forge.login();
    const headers = await forge.headers(forge.claims({ iss: 'other' }), login);

    const error = await verifier.verifyCall({ headers }).then(
      () => new Error('resolved'),
      (caught: Error) => caught,
    );

    expect(error).toBeInstanceOf(SiteAppCallRefusedError);
    expect(Object.keys(error).sort()).toEqual(['name', 'reason']);
    expect(error.cause).toBeUndefined();
    expect(error.stack).not.toContain('eyJ');
  });
});

describe('JiraSiteAppCallVerifier reading the login', () => {
  it('keeps a login that expires in 4 hours', async () => {
    const login = await forge.login(4 * 3600);

    const call = await verifier.verifyCall({
      headers: await forge.headers(forge.claims(), login),
    });

    expect(call.login?.token).toBe(login);
  });

  it.each([
    ['is missing', async () => undefined],
    ['can’t be read', async () => 'not-a-login'],
    ['has no expiry', async () => forge.token({ sub: 'app-login' })],
    ['has expired', async () => forge.login(-5)],
    ['lasts over 5 hours', async () => forge.login(5 * 3600 + 60)],
    ['claims to last a day longer', async () => forge.login(25 * 3600)],
  ])('answers no login when it %s', async (_title, login) => {
    const call = await verifier.verifyCall({
      headers: await forge.headers(forge.claims(), await login()),
    });

    expect(call.login).toBeNull();
  });
});
