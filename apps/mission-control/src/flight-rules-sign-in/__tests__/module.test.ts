import { createHash } from 'node:crypto';

import {
  GrantRevokedError,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  atlassianAccessToken,
  atlassianAuthorizeAddress,
  atlassianRefreshToken,
} from '#src/flight-rules-sign-in/__tests__/support/fake-atlassian-sign-in.ts';
import {
  atlassianCode,
  callerState,
  callerVerifier,
  ServedSignIn,
  signInPath,
  signInPrivateHeaders,
  signInPublicUrl,
  signInSettings,
} from '#src/flight-rules-sign-in/__tests__/support/served-sign-in.ts';
import { SealedSignInLogin } from '#src/flight-rules-sign-in/services/sign-in-login/sign-in-login.ts';

const refusal = {
  statusCode: 400,
  code: 'SIGN_IN_REFUSED',
  message: 'This sign-in was refused.',
};

const scopes = [
  'offline_access',
  'read:jira-work',
  'write:jira-work',
  'read:jira-user',
  'read:page:confluence',
  'write:page:confluence',
  'read:space:confluence',
  'read:comment:confluence',
  'write:comment:confluence',
  'read:attachment:confluence',
  'write:attachment:confluence',
  'read:content-details:confluence',
];

let served = new ServedSignIn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  served = new ServedSignIn();
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

describe('the flight-rules sign-in', () => {
  it('takes a person without a Dash account from start to a login', async () => {
    const started = await served.start();
    const state = ServedSignIn.parameter(started.headers.location, 'state');
    const returned = await served.callback({ state, code: atlassianCode });
    const ticket = ServedSignIn.parameter(returned.headers.location, 'ticket');
    const answer = await served.token({ ticket });

    const login = new SealedSignInLogin({
      secret: signInSettings.loginSecret,
    }).open({
      login: answer.json<{ login: string }>().login,
      verifier: callerVerifier,
    });

    expect(started.statusCode).toBe(302);
    expect(started.headers.location).toContain(atlassianAuthorizeAddress);
    expect(served.atlassian.app).toEqual({
      clientId: signInSettings.clientId,
      clientSecret: signInSettings.clientSecret,
      redirectUri: `${signInPublicUrl}/oauth/flight-rules/atlassian/callback`,
    });
    expect(served.atlassian.authorizations[0]?.scopes).toEqual(scopes);
    expect(returned.statusCode).toBe(302);
    expect(answer.statusCode).toBe(200);
    expect(answer.json()).toEqual({
      accessToken: atlassianAccessToken,
      expiresAt: '2030-01-01T00:00:00.000Z',
      scope: 'offline_access read:jira-work',
      login: expect.any(String),
    });
    expect(login).toMatchObject({
      appId: signInSettings.clientId,
      refreshToken: atlassianRefreshToken,
    });
  });

  it('sends the redirect back only to 127.0.0.1 on the port of the start, with a ticket and the caller’s state', async () => {
    const response = await served.callback({
      state: await served.startedState(),
      code: atlassianCode,
    });

    const url = new URL(String(response.headers.location));
    expect(`${url.origin}${url.pathname}`).toBe(
      'http://127.0.0.1:51000/callback',
    );
    expect([...url.searchParams.keys()]).toEqual(['ticket', 'state']);
    expect(url.searchParams.get('state')).toBe(callerState);
    expect(url.toString()).not.toContain(atlassianCode);
    expect(served.atlassian.exchanges).toEqual([]);
  });

  it('exchanges the code with the PKCE verifier of the challenge it sent Atlassian', async () => {
    await served.token({ ticket: await served.ticket() });

    const [exchange] = served.atlassian.exchanges;
    expect(exchange?.code).toBe(atlassianCode);
    expect(
      createHash('sha256')
        .update(exchange?.codeVerifier ?? '')
        .digest('base64url'),
    ).toBe(served.atlassian.authorizations[0]?.codeChallenge);
  });
});

describe('the flight-rules sign-in in the browser', () => {
  it.each([
    ['a port under 1024', { port: '1023' }],
    ['a port over 65535', { port: '65536' }],
    ['a host for a port', { port: 'evil.example' }],
    ['a short challenge', { challenge: 'c'.repeat(42) }],
    ['a short state', { state: 's'.repeat(21) }],
    ['a long state', { state: 's'.repeat(129) }],
  ])('refuses a start with %s on a plain page', async (_name, query) => {
    const response = await served.start(query);

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('This sign-in was refused.\n');
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.headers.location).toBeUndefined();
    expect(response.headers).toMatchObject(signInPrivateHeaders);
  });

  it('shows a plain page and no redirect for a state it did not sign', async () => {
    const response = await served.callback({
      state: `${await served.startedState()}x`,
      code: atlassianCode,
    });

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('This sign-in was refused.\n');
    expect(response.headers.location).toBeUndefined();
  });

  it.each([
    ['a refusal by the person', { error: 'access_denied' }, 'access_denied'],
    ['another error', { error: 'server_error<secret>' }, 'provider_error'],
    ['neither a code nor an error', {}, 'provider_error'],
  ])(
    'hands %s back without Atlassian’s text or a ticket',
    async (_name, query, error) => {
      const response = await served.callback({
        state: await served.startedState(),
        ...query,
      });

      expect(response.headers.location).toBe(
        `http://127.0.0.1:51000/callback?error=${error}&state=${callerState}`,
      );
    },
  );
});

describe('the flight-rules sign-in token refusals', () => {
  it.each([
    ['the wrong verifier', { verifier: 'w'.repeat(43) }],
    ['a malformed verifier', { verifier: 'short' }],
    ['a changed ticket', { ticket: 'v1.a.b.c' }],
    ['an empty ticket', { ticket: '' }],
  ])(
    'refuses a token call with %s without calling Atlassian',
    async (_name, body) => {
      const response = await served.token({
        ticket: await served.ticket(),
        ...body,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual(refusal);
      expect(served.atlassian.exchanges).toEqual([]);
    },
  );

  it('refuses a body without a ticket the same way', async () => {
    const response = await served.token({});

    expect(response.json()).toEqual(refusal);
  });

  it('refuses a ticket after two minutes', async () => {
    const ticket = await served.ticket();
    vi.advanceTimersByTime(2 * 60 * 1000);

    const response = await served.token({ ticket });

    expect(response.json()).toEqual(refusal);
    expect(served.atlassian.exchanges).toEqual([]);
  });

  it('refuses a replayed ticket once Atlassian refuses the spent code', async () => {
    const ticket = await served.ticket();
    await served.token({ ticket });
    served.atlassian.failure = new GrantRevokedError({ provider: 'jira' });

    const replayed = await served.token({ ticket });

    expect(replayed.statusCode).toBe(400);
    expect(replayed.json()).toEqual(refusal);
    expect(replayed.headers).toMatchObject(signInPrivateHeaders);
  });
});

describe('the flight-rules sign-in when Atlassian or the request fails', () => {
  it.each([
    ['times out', new SignInTimedOutError({ provider: 'jira' })],
    ['can’t be reached', new SignInUnreachableError({ provider: 'jira' })],
    [
      'answers a server error',
      new SignInAnswerUnexpectedError({ provider: 'jira', status: 503 }),
    ],
  ])('answers 502 after one try when Atlassian %s', async (_name, failure) => {
    served.atlassian.failure = failure;

    const response = await served.token({ ticket: await served.ticket() });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: 'ATLASSIAN_UNAVAILABLE' });
    expect(response.headers).toMatchObject(signInPrivateHeaders);
    expect(served.atlassian.exchanges).toHaveLength(1);
  });

  it.each([
    ['a refresh token', { refreshToken: null }],
    ['an expiry', { accessTokenExpiresAt: null }],
  ])('answers 502 for a grant without %s', async (_name, missing) => {
    served.atlassian.grant = { ...served.atlassian.grant, ...missing };

    const response = await served.token({ ticket: await served.ticket() });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ code: 'ATLASSIAN_UNAVAILABLE' });
  });

  it.each([
    ['a body over 32 KB', 'application/json', 'x'.repeat(33 * 1024), 413],
    ['an unknown media type', 'application/xml', '<ticket/>', 415],
  ])(
    'refuses %s with the private headers',
    async (_name, type, payload, status) => {
      const app = await served.server();

      const response = await app.inject({
        method: 'POST',
        url: `${signInPath}/token`,
        headers: { 'content-type': type },
        payload,
      });

      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({ code: 'INVALID_REQUEST' });
      expect(response.headers).toMatchObject(signInPrivateHeaders);
    },
  );
});

describe('the flight-rules sign-in unserved routes', () => {
  it.each(['start', 'callback', 'token', 'refresh'])(
    'answers 404 for %s without the settings',
    async (route) => {
      await served.stop();
      served = new ServedSignIn({ settings: null });
      const app = await served.server();
      const posted = route === 'token' || route === 'refresh';

      const response = await app.inject({
        method: posted ? 'POST' : 'GET',
        url: `${signInPath}/${route}?code=${atlassianCode}`,
        ...(posted && {
          headers: { 'content-type': 'application/json' },
          payload: '{not json',
        }),
      });

      expect(response.statusCode).toBe(404);
      expect(response.body).not.toContain(atlassianCode);
    },
  );

  it.each(['start', 'callback'])('serves no HEAD for %s', async (route) => {
    const app = await served.server();

    const response = await app.inject({
      method: 'HEAD',
      url: `${signInPath}/${route}`,
    });

    expect(response.statusCode).toBe(404);
    expect(served.atlassian.authorizations).toEqual([]);
  });
});
