import {
  GrantRevokedError,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { atlassianRefreshToken } from '#src/flight-rules-sign-in/__tests__/support/fake-atlassian-sign-in.ts';
import {
  callerChallenge,
  callerVerifier,
  ServedSignIn,
  signInPath,
  signInPrivateHeaders,
  signInSettings,
} from '#src/flight-rules-sign-in/__tests__/support/served-sign-in.ts';
import { SealedSignInLogin } from '#src/flight-rules-sign-in/services/sign-in-login/sign-in-login.ts';

const ended = {
  statusCode: 401,
  code: 'SIGN_IN_AGAIN',
  message: 'This login can’t be renewed. Sign in again.',
};

const logins = new SealedSignInLogin({ secret: signInSettings.loginSecret });

const contents = {
  loginId: '00000000-0000-4000-8000-00000000000a',
  appId: signInSettings.clientId,
  challenge: callerChallenge,
  refreshToken: atlassianRefreshToken,
};

const otherSecretLogins = new SealedSignInLogin({
  secret: 'another-login-secret-that-is-long-enough',
});

let served = new ServedSignIn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  served = new ServedSignIn();
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

describe('a flight-rules renewal', () => {
  it('gives a new access token and a new sealed login with the same id', async () => {
    const login = await served.login();
    served.atlassian.grant = {
      ...served.atlassian.grant,
      accessToken: 'renewed-access-token',
      accessTokenExpiresAt: '2031-01-01T00:00:00.000Z',
      refreshToken: 'renewed-refresh-token',
    };

    const response = await served.renew({ login });

    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject(signInPrivateHeaders);
    expect(response.json()).toEqual({
      accessToken: 'renewed-access-token',
      expiresAt: '2031-01-01T00:00:00.000Z',
      scope: 'offline_access read:jira-work',
      login: expect.any(String),
    });
    expect(served.atlassian.renewals).toEqual([
      { refreshToken: atlassianRefreshToken },
    ]);
    const open = (value: string) =>
      logins.open({ login: value, verifier: callerVerifier });
    const renewed = response.json<{ login: string }>().login;
    expect(renewed).not.toBe(login);
    expect(open(renewed)).toMatchObject({
      loginId: open(login).loginId,
      appId: signInSettings.clientId,
      challenge: callerChallenge,
      refreshToken: 'renewed-refresh-token',
    });
  });

  it('takes the same login twice, sending Atlassian its refresh token both times', async () => {
    const login = await served.login();
    served.atlassian.grant = {
      ...served.atlassian.grant,
      refreshToken: 'renewed-refresh-token',
    };

    const first = await served.renew({ login });
    const second = await served.renew({ login });

    expect([first.statusCode, second.statusCode]).toEqual([200, 200]);
    expect(served.atlassian.renewals).toEqual([
      { refreshToken: atlassianRefreshToken },
      { refreshToken: atlassianRefreshToken },
    ]);
  });
});

describe('a refused flight-rules renewal', () => {
  it.each([
    ['a changed login', () => ({ login: `${logins.issue(contents)}x` })],
    ['an empty login', () => ({ login: '' })],
    ['a refresh token', () => ({ login: atlassianRefreshToken })],
    [
      'a login sealed with another secret',
      () => ({ login: otherSecretLogins.issue(contents) }),
    ],
    [
      'a login for another Atlassian app',
      () => ({ login: logins.issue({ ...contents, appId: 'another-app' }) }),
    ],
    [
      'the wrong verifier',
      () => ({ login: logins.issue(contents), verifier: 'w'.repeat(43) }),
    ],
    [
      'a malformed verifier',
      () => ({ login: logins.issue(contents), verifier: 'short' }),
    ],
  ])('says to sign in again for %s, without Atlassian', async (_name, body) => {
    const response = await served.renew(body());

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(ended);
    expect(response.headers).toMatchObject(signInPrivateHeaders);
    expect(served.atlassian.renewals).toEqual([]);
  });

  it('says to sign in again for a ticket sent as a login', async () => {
    const response = await served.renew({ login: await served.ticket() });

    expect(response.json()).toEqual(ended);
    expect(served.atlassian.renewals).toEqual([]);
  });

  it('says to sign in again when Atlassian refuses the refresh token', async () => {
    const login = await served.login();
    served.atlassian.failure = new GrantRevokedError({ provider: 'jira' });

    const response = await served.renew({ login });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual(ended);
    expect(served.atlassian.renewals).toHaveLength(1);
  });
});

describe('a flight-rules renewal when Atlassian is down', () => {
  const unavailable = {
    statusCode: 502,
    code: 'ATLASSIAN_UNAVAILABLE',
    message: 'Atlassian is unavailable. Try again later.',
  };

  it.each([
    ['times out', new SignInTimedOutError({ provider: 'jira' })],
    ['can’t be reached', new SignInUnreachableError({ provider: 'jira' })],
    [
      'answers a server error',
      new SignInAnswerUnexpectedError({ provider: 'jira', status: 503 }),
    ],
  ])(
    'says to try later when Atlassian %s, and renews that login afterwards',
    async (_name, failure) => {
      const login = await served.login();
      served.atlassian.failure = failure;

      const response = await served.renew({ login });

      expect(response.statusCode).toBe(502);
      expect(response.json()).toEqual(unavailable);
      expect(served.atlassian.renewals).toHaveLength(1);
      served.atlassian.failure = null;
      expect((await served.renew({ login })).statusCode).toBe(200);
    },
  );

  it.each([
    ['a refresh token', { refreshToken: null }],
    ['an expiry', { accessTokenExpiresAt: null }],
  ])('says to try later for a grant without %s', async (_name, missing) => {
    const login = await served.login();
    served.atlassian.grant = { ...served.atlassian.grant, ...missing };

    const response = await served.renew({ login });

    expect(response.json()).toEqual(unavailable);
  });
});

describe('a flight-rules renewal that fails unexpectedly', () => {
  it('answers a private internal error that says nothing of the failure', async () => {
    const login = await served.login();
    served.atlassian.failure = new TypeError(`leaked ${atlassianRefreshToken}`);

    const response = await served.renew({ login });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'The sign-in failed.',
    });
    expect(response.headers).toMatchObject(signInPrivateHeaders);
  });
});

describe('a malformed flight-rules renewal', () => {
  it.each([
    ['no login', 'application/json', '{"verifier":"v"}', 400],
    ['no verifier', 'application/json', '{"login":"l"}', 400],
    ['a body that is not JSON', 'application/json', '{not json', 400],
    ['a body over 32 KB', 'application/json', 'x'.repeat(33 * 1024), 413],
    ['an unknown media type', 'application/xml', '<login/>', 415],
  ])(
    'is not told to sign in again for %s',
    async (_name, type, payload, status) => {
      const app = await served.server();

      const response = await app.inject({
        method: 'POST',
        url: `${signInPath}/refresh`,
        headers: { 'content-type': type },
        payload,
      });

      expect(response.statusCode).toBe(status);
      expect(response.json()).toMatchObject({
        code: status === 400 ? 'SIGN_IN_REFUSED' : 'INVALID_REQUEST',
      });
      expect(response.headers).toMatchObject(signInPrivateHeaders);
      expect(served.atlassian.renewals).toEqual([]);
    },
  );
});
