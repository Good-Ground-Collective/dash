import { inspect } from 'node:util';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  GrantRevokedError,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
} from '@dash/integrations-core';

import { FakeAtlassian } from '#src/__tests__/support/fake-atlassian.ts';
import { AtlassianOauth } from '#src/services/atlassian-oauth/atlassian-oauth.ts';

const { APP: app } = FakeAtlassian;
const tokenAddress = 'https://auth.atlassian.com/oauth/token';
const answer = {
  access_token: 'the-access-token',
  expires_in: 3600,
  refresh_token: 'the-new-refresh-token',
  scope: 'read:jira-work offline_access',
  token_type: 'Bearer',
};
const secrets = [
  app.clientSecret,
  'the-code',
  'the-verifier',
  'the-old-refresh-token',
  answer.access_token,
  answer.refresh_token,
];

const requests = [
  {
    request: 'an exchange',
    send: (oauth: AtlassianOauth) =>
      oauth.exchangeCode({ code: 'the-code', codeVerifier: 'the-verifier' }),
  },
  {
    request: 'a renewal',
    send: (oauth: AtlassianOauth) =>
      oauth.renewGrant({ refreshToken: 'the-old-refresh-token' }),
  },
];

class Rejection {
  static async of(pending: Promise<unknown>): Promise<Error> {
    return pending.then(
      () => expect.fail('Expected a rejection'),
      (error: Error) => error,
    );
  }

  /** Checks the error's text, stack, cause and every property. */
  static expectNoSecrets(error: Error): void {
    const shown = `${String(error)}\n${inspect(error, { depth: Infinity, showHidden: true })}`;
    for (const secret of secrets) {
      expect(shown).not.toContain(secret);
    }
    expect(error.cause).toBeUndefined();
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AtlassianOauth authorizeUrl', () => {
  const oauth = new AtlassianOauth(app);
  const base =
    'https://auth.atlassian.com/authorize?audience=api.atlassian.com&client_id=the-client-id&scope=read%3Ajira-work+offline_access&redirect_uri=https%3A%2F%2Fdash.example%2Fjira%2Fcallback&state=the-state&response_type=code&prompt=consent';
  const request = {
    state: 'the-state',
    scopes: ['read:jira-work', 'offline_access'],
  };

  it('builds the address without a PKCE challenge', () => {
    expect(oauth.authorizeUrl(request)).toBe(base);
  });

  it('adds an S256 PKCE challenge', () => {
    expect(
      oauth.authorizeUrl({ ...request, codeChallenge: 'the-challenge' }),
    ).toBe(`${base}&code_challenge=the-challenge&code_challenge_method=S256`);
  });
});

describe('AtlassianOauth exchangeCode', () => {
  it('exchanges a code for a grant with its scope', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-01T12:00:00Z') });
    const atlassian = FakeAtlassian.answering(answer);

    await expect(
      atlassian.oauth.exchangeCode({
        code: 'the-code',
        codeVerifier: 'the-verifier',
      }),
    ).resolves.toEqual({
      accessToken: 'the-access-token',
      accessTokenExpiresAt: '2027-01-01T13:00:00.000Z',
      refreshToken: 'the-new-refresh-token',
      refreshTokenExpiresAt: null,
      scope: 'read:jira-work offline_access',
    });
    expect(atlassian.requests).toEqual([
      {
        address: tokenAddress,
        init: expect.objectContaining({ method: 'POST', redirect: 'manual' }),
      },
    ]);
    expect(atlassian.sentBody).toEqual({
      grant_type: 'authorization_code',
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code: 'the-code',
      redirect_uri: app.redirectUri,
      code_verifier: 'the-verifier',
    });
  });

  it('sends no verifier when none is given', async () => {
    const atlassian = FakeAtlassian.answering(answer);

    await atlassian.oauth.exchangeCode({ code: 'the-code' });

    expect(atlassian.sentBody).not.toHaveProperty('code_verifier');
  });

  it('sends an empty code on for Atlassian to judge', async () => {
    const atlassian = FakeAtlassian.answering(answer);

    await atlassian.oauth.exchangeCode({ code: '' });

    expect(atlassian.sentBody).toHaveProperty('code', '');
  });

  it('gives a grant without a refresh token when none comes', async () => {
    const atlassian = FakeAtlassian.answering({
      ...answer,
      refresh_token: undefined,
    });

    await expect(
      atlassian.oauth.exchangeCode({ code: 'the-code' }),
    ).resolves.toMatchObject({ refreshToken: null });
  });
});

describe('AtlassianOauth renewGrant', () => {
  it('renews a login with its refresh token', async () => {
    const atlassian = FakeAtlassian.answering(answer);

    await expect(
      atlassian.oauth.renewGrant({ refreshToken: 'the-old-refresh-token' }),
    ).resolves.toMatchObject({ refreshToken: 'the-new-refresh-token' });
    expect(atlassian.requests[0]?.address).toBe(tokenAddress);
    expect(atlassian.sentBody).toEqual({
      grant_type: 'refresh_token',
      client_id: app.clientId,
      client_secret: app.clientSecret,
      refresh_token: 'the-old-refresh-token',
    });
  });

  it('rejects an answer without a new refresh token', async () => {
    const atlassian = FakeAtlassian.answering({
      ...answer,
      refresh_token: undefined,
    });

    const error = await Rejection.of(
      atlassian.oauth.renewGrant({ refreshToken: 'the-old-refresh-token' }),
    );

    expect(error).toBeInstanceOf(SignInAnswerUnexpectedError);
    Rejection.expectNoSecrets(error);
  });
});

describe('AtlassianOauth request that cannot be built', () => {
  it.each([
    {
      request: 'an exchange',
      send: (oauth: AtlassianOauth) =>
        oauth.exchangeCode({
          // @ts-expect-error -- a code that is not text breaks the request schema
          code: ['the-code'],
          codeVerifier: 'the-verifier',
        }),
    },
    {
      request: 'a renewal',
      send: (oauth: AtlassianOauth) =>
        oauth.renewGrant({
          // @ts-expect-error -- a token that is not text breaks the request schema
          refreshToken: ['the-old-refresh-token'],
        }),
    },
  ])('fails $request with its own error, sending nothing', async ({ send }) => {
    const atlassian = FakeAtlassian.answering(answer);

    const error = await Rejection.of(send(atlassian.oauth));

    expect(error).toBeInstanceOf(z.ZodError);
    expect(atlassian.requests).toHaveLength(0);
    Rejection.expectNoSecrets(error);
  });
});

describe.each(requests)('AtlassianOauth refused $request', ({ send }) => {
  it.each([403, 400])(
    'reads invalid_grant with status %i as a refused login',
    async (status) => {
      const { oauth } = new FakeAtlassian({
        reply: async () =>
          Response.json(
            { error: 'invalid_grant', error_description: secrets.join(' ') },
            { status },
          ),
      });

      const error = await Rejection.of(send(oauth));

      expect(error).toBeInstanceOf(GrantRevokedError);
      Rejection.expectNoSecrets(error);
    },
  );

  it.each([
    {
      name: 'another refusal',
      status: 403,
      body: JSON.stringify({ error: 'access_denied', echo: secrets }),
    },
    { name: 'a server error', status: 500, body: secrets.join(' ') },
    { name: 'a redirect', status: 302, body: JSON.stringify(answer) },
    { name: 'text that is not JSON', status: 200, body: secrets.join(' ') },
    {
      name: 'JSON that is not a grant',
      status: 200,
      body: JSON.stringify({ echo: secrets }),
    },
    {
      name: 'a lifetime too long to give an expiry date',
      status: 200,
      body: JSON.stringify({ ...answer, expires_in: 9e12 }),
    },
  ])('reports $name as unexpected', async ({ status, body }) => {
    const atlassian = new FakeAtlassian({
      reply: async () =>
        new Response(body, {
          status,
          headers: { location: 'https://elsewhere.example/' },
        }),
    });

    const error = await Rejection.of(send(atlassian.oauth));

    expect(error).toBeInstanceOf(SignInAnswerUnexpectedError);
    expect(error).toMatchObject({ status });
    expect(atlassian.requests).toHaveLength(1);
    Rejection.expectNoSecrets(error);
  });
});

describe.each(requests)('AtlassianOauth unanswered $request', ({ send }) => {
  it('gives up on a slow answer', async () => {
    const atlassian = new FakeAtlassian({
      timeoutMs: 5,
      reply: async (init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new Error(String(init.body)));
          });
        }),
    });

    const error = await Rejection.of(send(atlassian.oauth));

    expect(error).toBeInstanceOf(SignInTimedOutError);
    expect(atlassian.requests).toHaveLength(1);
    Rejection.expectNoSecrets(error);
  });

  it('gives up on a body that is slow to finish', async () => {
    const { oauth } = new FakeAtlassian({
      timeoutMs: 5,
      reply: async (init) =>
        new Response(
          new ReadableStream({
            start: (controller) => {
              init.signal?.addEventListener('abort', () => {
                controller.error(new Error(String(init.body)));
              });
            },
          }),
        ),
    });

    const error = await Rejection.of(send(oauth));

    expect(error).toBeInstanceOf(SignInTimedOutError);
    Rejection.expectNoSecrets(error);
  });

  it('reports a failed request as unreachable', async () => {
    const { oauth } = new FakeAtlassian({
      reply: async () => Promise.reject(new TypeError(secrets.join(' '))),
    });

    const error = await Rejection.of(send(oauth));

    expect(error).toBeInstanceOf(SignInUnreachableError);
    Rejection.expectNoSecrets(error);
  });
});
